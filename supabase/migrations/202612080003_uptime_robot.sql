-- Preserve existing Better Stack records and add read-only UptimeRobot enrollment.
create unique index uptime_robot_single_enabled on public.monitoring_checks(site_id) where provider='uptime_robot' and enabled;
alter table public.monitoring_checks add column sync_attempt_at timestamptz;

create table studio_private.provider_sync_leases (provider text primary key, attempted_at timestamptz not null);
revoke all on studio_private.provider_sync_leases from public,anon,authenticated;

create function public.studio_begin_robot_link(p_site uuid) returns text
language plpgsql security definer set search_path='' as $$
declare last_attempt timestamptz;
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','engineer') then raise insufficient_privilege; end if;
  select monitor_attempt_at into last_attempt from public.sites where id=p_site for update;
  if not found then raise invalid_parameter_value; end if;
  if last_attempt > now() - interval '1 minute' then return 'busy'; end if;
  update public.sites set monitor_attempt_at=clock_timestamp() where id=p_site;
  return 'ok';
end $$;

create function public.studio_bind_robot(p_site uuid,p_id text,p_kind text,p_url text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.sites where id=p_site and url=p_url for update;
  if not found or p_id !~ '^[0-9]{1,32}$' or p_kind not in ('http','content') then raise invalid_parameter_value; end if;
  update public.monitoring_checks set enabled=false
    where site_id=p_site and enabled and (provider,external_id)<>('uptime_robot',p_id);
  insert into public.monitoring_checks(site_id,kind,provider,external_id,enabled,interval_seconds)
    values(p_site,p_kind,'uptime_robot',p_id,true,300)
    on conflict(provider,external_id) do update set enabled=true
    where public.monitoring_checks.site_id=excluded.site_id and public.monitoring_checks.kind=excluded.kind;
  if not found then raise unique_violation; end if;
  update public.sites set monitor_error='' where id=p_site;
end $$;

create function public.studio_claim_robot_sync(p_limit integer)
returns table(site_id uuid,external_id text,url text,kind text,expected_text text)
language plpgsql security definer set search_path='' as $$
begin
  if p_limit is null or p_limit<1 or p_limit>30 then raise invalid_parameter_value; end if;
  insert into studio_private.provider_sync_leases(provider,attempted_at) values('uptime_robot',clock_timestamp())
  on conflict(provider) do update set attempted_at=excluded.attempted_at
    where studio_private.provider_sync_leases.attempted_at<=excluded.attempted_at - interval '50 seconds';
  if not found then return; end if;
  return query
    with batch as (
      select m.id from public.monitoring_checks m where m.provider='uptime_robot' and m.enabled
      order by m.sync_attempt_at nulls first,m.id limit p_limit for update
    ), claimed as (
      update public.monitoring_checks m set sync_attempt_at=clock_timestamp() from batch
      where m.id=batch.id returning m.site_id,m.external_id,m.kind
    )
    select c.site_id,c.external_id,s.url,c.kind,s.expected_text from claimed c join public.sites s on s.id=c.site_id;
end $$;

revoke all on function public.studio_begin_robot_link(uuid) from public,anon;
grant execute on function public.studio_begin_robot_link(uuid) to authenticated;
revoke all on function public.studio_bind_robot(uuid,text,text,text),public.studio_claim_robot_sync(integer) from public,anon,authenticated;
grant execute on function public.studio_bind_robot(uuid,text,text,text),public.studio_claim_robot_sync(integer) to service_role;

create function public.studio_observe_provider_monitor(p_provider text,p_id text,p_observed timestamptz,p_state text,p_checked timestamptz,
 p_interval integer,p_tls boolean,p_tls_notice integer,p_incidents jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare check_row public.monitoring_checks%rowtype; item jsonb; recovered timestamptz; started timestamptz; external_incident text;
begin
  select * into check_row from public.monitoring_checks where provider=p_provider and external_id=p_id and enabled for update;
  if not found then return false; end if;
  if check_row.observed_at > p_observed then return true; end if;
  update public.monitoring_checks set provider_status=p_state,last_checked_at=greatest(check_row.last_checked_at,p_checked),observed_at=p_observed,
    interval_seconds=p_interval,tls_verified=p_tls,tls_expiry_notice_days=p_tls_notice where id=check_row.id;
  update public.sites set monitor_error='' where id=check_row.site_id and monitor_error<>'';
  for item in select value from jsonb_array_elements(p_incidents) loop
    external_incident:=item->>'id'; started:=(item->>'started')::timestamptz; recovered:=(item->>'recovered')::timestamptz;
    if external_incident !~ '^[0-9]{1,32}$' or started is null or (recovered is not null and recovered<started) then
      raise invalid_parameter_value;
    end if;
    insert into public.monitoring_incidents(check_id,provider_incident_id,severity,status,opened_at,recovered_at,provider_observed_at)
    values (check_row.id,external_incident,'high','open',started,recovered,p_observed)
    on conflict(check_id,provider_incident_id) do update set
      recovered_at=excluded.recovered_at,provider_observed_at=excluded.provider_observed_at,
      status=case when public.monitoring_incidents.recovered_at is not null and excluded.recovered_at is null then 'open' else public.monitoring_incidents.status end,
      closed_at=case when public.monitoring_incidents.recovered_at is not null and excluded.recovered_at is null then null else public.monitoring_incidents.closed_at end
    where public.monitoring_incidents.recovered_at is distinct from excluded.recovered_at
      and (public.monitoring_incidents.provider_observed_at is null or public.monitoring_incidents.provider_observed_at<=excluded.provider_observed_at)
      and (p_provider<>'uptime_robot' or excluded.recovered_at is not null);
  end loop;
  return true;
end $$;

create or replace function public.studio_observe_monitor(p_id text,p_observed timestamptz,p_state text,p_checked timestamptz,
 p_interval integer,p_tls boolean,p_tls_notice integer,p_incidents jsonb) returns boolean
language sql security definer set search_path='' as $$
  select public.studio_observe_provider_monitor('better_stack',p_id,p_observed,p_state,p_checked,p_interval,p_tls,p_tls_notice,p_incidents)
$$;

create or replace function public.studio_bind_monitor(p_site uuid,p_id text,p_kind text,p_url text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.sites where id=p_site and url=p_url for update;
  if not found or p_id !~ '^[0-9]{1,32}$' or p_kind not in ('http','content') then raise invalid_parameter_value; end if;
  update public.monitoring_checks set enabled=false
    where site_id=p_site and enabled and (provider,external_id)<>('better_stack',p_id);
  insert into public.monitoring_checks(site_id,kind,provider,external_id,enabled)
    values(p_site,p_kind,'better_stack',p_id,true)
    on conflict(provider,external_id) do update set enabled=true
    where public.monitoring_checks.site_id=excluded.site_id and public.monitoring_checks.kind=excluded.kind;
  if not found then raise unique_violation; end if;
end $$;

revoke all on function public.studio_observe_provider_monitor(text,text,timestamptz,text,timestamptz,integer,boolean,integer,jsonb) from public,anon,authenticated;
grant execute on function public.studio_observe_provider_monitor(text,text,timestamptz,text,timestamptz,integer,boolean,integer,jsonb) to service_role;
