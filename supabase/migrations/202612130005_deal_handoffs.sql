alter table public.deals add constraint deals_client_and_id unique (client_id, id);

create table public.deal_handoffs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null unique,
  client_id uuid not null,
  project_id uuid not null unique,
  approved_on date,
  approval_reference text not null default '' check (length(approval_reference) <= 500),
  launched_on date,
  renewal_not_required boolean not null default false,
  revision integer not null default 1,
  created_by uuid not null default auth.uid() references public.studio_members(user_id),
  created_at timestamptz not null default now(),
  foreign key (client_id, deal_id) references public.deals(client_id, id),
  foreign key (client_id, project_id) references public.projects(client_id, id),
  check ((approved_on is null) = (btrim(approval_reference) = '')),
  check (launched_on is null or (approved_on is not null and launched_on >= approved_on))
);

alter table public.deal_handoffs enable row level security;
revoke all on public.deal_handoffs from public, anon, authenticated;
grant select on public.deal_handoffs to authenticated;
create policy handoff_members_read on public.deal_handoffs for select to authenticated
  using ((select studio_private.member_role()) is not null);
create trigger capture_audit after insert or update on public.deal_handoffs
  for each row execute function studio_private.record_audit();

create function public.studio_start_handoff(
  p_deal uuid, p_project uuid, p_scope text, p_owner uuid, p_target_on date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  deal public.deals%rowtype;
  account uuid;
  project uuid;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into deal from public.deals where id = p_deal for update;
  if not found or deal.stage <> 'won' then raise invalid_parameter_value; end if;
  select project_id into project from public.deal_handoffs where deal_id = deal.id;
  if found then return project; end if;

  account := public.studio_convert_deal(deal.id);
  if p_project is null then
    if coalesce(length(btrim(p_scope)), 0) not between 1 and 6000 or not exists (
      select 1 from public.studio_members where user_id = p_owner and active and role <> 'viewer'
    ) then raise invalid_parameter_value; end if;
    insert into public.projects(client_id, name, scope, owner_id, due_on, stage)
    values (account, deal.title, btrim(p_scope), p_owner, p_target_on, 'scoped')
    returning id into project;
  else
    select p.id into project from public.projects p
    join public.studio_members m on m.user_id = p.owner_id and m.active and m.role <> 'viewer'
    where p.id = p_project and p.client_id = account and btrim(p.scope) <> ''
    for update of p;
    if not found then raise invalid_parameter_value; end if;
  end if;

  insert into public.deal_handoffs(deal_id, client_id, project_id)
  values (deal.id, account, project);
  return project;
end $$;

create function public.studio_update_handoff(
  p_id uuid, p_revision integer, p_approved_on date, p_approval_reference text,
  p_launched_on date, p_renewal_not_required boolean, p_renewal_on date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  handoff public.deal_handoffs%rowtype;
  day date := timezone('America/Toronto', now())::date;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into handoff from public.deal_handoffs where id = p_id for update;
  if not found then raise invalid_parameter_value; end if;
  if p_revision is distinct from handoff.revision then
    raise exception 'Delivery handoff was updated by someone else' using errcode = '40001';
  end if;
  if p_approved_on > day or p_launched_on > day or (p_renewal_not_required and p_renewal_on is not null)
    then raise invalid_parameter_value; end if;

  update public.deal_handoffs
  set approved_on = p_approved_on, approval_reference = coalesce(btrim(p_approval_reference), ''),
      launched_on = p_launched_on, renewal_not_required = p_renewal_not_required, revision = revision + 1
  where id = handoff.id;

  if p_launched_on is not null then
    update public.projects set stage = 'launched'
    where id = handoff.project_id and stage not in ('launched','support');
  end if;
  if p_renewal_on is not null then
    update public.clients set renewal_on = p_renewal_on
    where id = handoff.client_id and renewal_on is distinct from p_renewal_on;
  end if;
  return handoff.project_id;
end $$;

revoke all on function public.studio_start_handoff(uuid,uuid,text,uuid,date),
  public.studio_update_handoff(uuid,integer,date,text,date,boolean,date) from public, anon;
grant execute on function public.studio_start_handoff(uuid,uuid,text,uuid,date),
  public.studio_update_handoff(uuid,integer,date,text,date,boolean,date) to authenticated;
