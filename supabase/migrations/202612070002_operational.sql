drop policy own_profile on public.saved_profiles;
create policy own_profile_read on public.saved_profiles for select to authenticated
  using (owner_id = auth.uid() and (select studio_private.member_role()) is not null);
create policy own_profile_write on public.saved_profiles for insert to authenticated
  with check (owner_id = auth.uid() and (select studio_private.member_role()) in ('admin','sales','engineer'));
create policy own_profile_delete on public.saved_profiles for delete to authenticated
  using (owner_id = auth.uid() and (select studio_private.member_role()) in ('admin','sales','engineer'));

create function studio_private.check_project_company() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.project_id is not null and not exists (
    select 1 from public.projects p join public.clients c on p.client_id = c.id
    where p.id = new.project_id and c.company_id = new.company_id
  ) then
    raise exception 'Project does not belong to company' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function studio_private.check_project_company() from public;
create trigger activity_project_company before insert or update on public.activities
  for each row execute function studio_private.check_project_company();
create trigger task_project_company before insert or update on public.tasks
  for each row execute function studio_private.check_project_company();

create table studio_private.import_windows (
  user_id uuid primary key references public.studio_members(user_id),
  window_started timestamptz not null, requests integer not null
);
create function public.studio_claim_import() returns boolean
language plpgsql security definer set search_path = '' as $$
declare attempts integer;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  insert into studio_private.import_windows(user_id,window_started,requests) values (auth.uid(),now(),1)
  on conflict (user_id) do update set
    requests = case when studio_private.import_windows.window_started < now() - interval '1 minute' then 1 else least(studio_private.import_windows.requests+1,4) end,
    window_started = case when studio_private.import_windows.window_started < now() - interval '1 minute' then now() else studio_private.import_windows.window_started end
  returning requests into attempts;
  return attempts <= 3;
end $$;
revoke all on function public.studio_claim_import() from public, anon;
grant execute on function public.studio_claim_import() to authenticated;

create table public.monitoring_checks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id), kind text not null check (kind in ('http','content','tls','readiness','heartbeat','staging_flow')),
  provider text not null check (provider in ('better_stack','uptime_robot','uptime_kuma')),
  external_id text not null,
  enabled boolean not null default false,
  unique (provider,external_id)
);
create table public.monitoring_incidents (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.monitoring_checks(id),
  provider_incident_id text not null,
  severity text not null check (severity in ('low','medium','high','critical')),
  status text not null check (status in ('open','investigating','resolved')),
  opened_at timestamptz not null,
  recovered_at timestamptz,
  owner_id uuid references public.studio_members(user_id),
  investigation_notes text not null default '',
  client_update text not null default '',
  unique (check_id,provider_incident_id)
);
alter table public.monitoring_checks enable row level security;
alter table public.monitoring_incidents enable row level security;
revoke all on public.monitoring_checks, public.monitoring_incidents from public, anon, authenticated;
grant select on public.monitoring_checks, public.monitoring_incidents to authenticated;
create policy checks_team_read on public.monitoring_checks for select to authenticated using ((select studio_private.member_role()) is not null);
create policy incidents_team_read on public.monitoring_incidents for select to authenticated using ((select studio_private.member_role()) is not null);
