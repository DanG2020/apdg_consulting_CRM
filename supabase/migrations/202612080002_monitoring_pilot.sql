alter table public.monitoring_checks
  add column provider_status text not null default 'pending' check (provider_status in ('up','down','validating','paused','pending','maintenance')),
  add column last_checked_at timestamptz,
  add column observed_at timestamptz,
  add column interval_seconds integer not null default 180 check (interval_seconds between 15 and 86400),
  add column tls_verified boolean not null default false,
  add column tls_expiry_notice_days integer;
alter table public.monitoring_incidents
  add column provider_observed_at timestamptz,
  add column acknowledged_at timestamptz,
  add column acknowledged_by uuid references public.studio_members(user_id),
  add column resolution_notes text not null default '',
  add column closed_at timestamptz;
alter table public.sites
  add column monitor_attempt_at timestamptz,
  add column monitor_error text not null default '';
create unique index better_stack_single_enabled on public.monitoring_checks(site_id) where provider='better_stack' and enabled;

revoke insert, update on public.sites from authenticated;
grant insert(client_id,project_id,name,url,hosting,tech_stack,domain_owner,health_url,expected_text,tls_check),
 update(client_id,project_id,name,url,hosting,tech_stack,domain_owner,health_url,expected_text,tls_check) on public.sites to authenticated;

create function studio_private.guard_connected_site() returns trigger language plpgsql set search_path='' as $$
begin
  if (new.url,new.expected_text,new.tls_check,new.client_id) is distinct from (old.url,old.expected_text,old.tls_check,old.client_id)
    and (old.monitor_attempt_at > now() - interval '1 minute' or exists (select 1 from public.monitoring_checks where site_id=old.id and enabled)) then
    raise exception 'Review the provider enrollment before changing this site' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function studio_private.guard_connected_site() from public;
create trigger guard_connected_site before update on public.sites for each row execute function studio_private.guard_connected_site();

create function public.studio_begin_monitor(p_site uuid, p_enroll boolean) returns text
language plpgsql security definer set search_path='' as $$
declare current_site public.sites%rowtype; enrolled boolean;
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','engineer') then raise insufficient_privilege; end if;
  select * into current_site from public.sites where id=p_site for update;
  if not found then raise invalid_parameter_value; end if;
  select exists(select 1 from public.monitoring_checks where site_id=p_site and provider='better_stack' and enabled) into enrolled;
  if p_enroll = enrolled then raise invalid_parameter_value; end if;
  if current_site.monitor_attempt_at > now() - (case when p_enroll then interval '1 minute' else interval '10 seconds' end) then
    return 'busy';
  end if;
  update public.sites set monitor_attempt_at=clock_timestamp() where id=p_site;
  return 'ok';
end $$;

create function public.studio_bind_monitor(p_site uuid,p_id text,p_kind text,p_url text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.sites where id=p_site and url=p_url for update;
  if not found or p_id !~ '^[0-9]{1,32}$' or p_kind not in ('http','content') then raise invalid_parameter_value; end if;
  insert into public.monitoring_checks(site_id,kind,provider,external_id,enabled)
  values (p_site,p_kind,'better_stack',p_id,true)
  on conflict(provider,external_id) do nothing;
  if not exists(select 1 from public.monitoring_checks where site_id=p_site and external_id=p_id and provider='better_stack' and enabled) then
    raise unique_violation;
  end if;
end $$;

create function public.studio_monitor_error(p_site uuid,p_error text) returns void
language sql security definer set search_path='' as $$
  update public.sites set monitor_error=left(p_error,500) where id=p_site
$$;

create function public.studio_provider_site(p_id text) returns text
language sql stable security definer set search_path='' as $$
  select s.url from public.monitoring_checks m join public.sites s on m.site_id=s.id
  where m.provider='better_stack' and m.external_id=p_id and m.enabled
$$;

create function public.studio_observe_monitor(p_id text,p_observed timestamptz,p_state text,p_checked timestamptz,
 p_interval integer,p_tls boolean,p_tls_notice integer,p_incidents jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare check_row public.monitoring_checks%rowtype; item jsonb; recovered timestamptz; started timestamptz; external_incident text;
begin
  select * into check_row from public.monitoring_checks where provider='better_stack' and external_id=p_id and enabled for update;
  if not found then return false; end if;
  if check_row.observed_at > p_observed then return true; end if;
  if check_row.last_checked_at is not null and p_checked is not null and check_row.last_checked_at > p_checked then return true; end if;
  update public.monitoring_checks set provider_status=p_state,last_checked_at=p_checked,observed_at=p_observed,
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
    where public.monitoring_incidents.provider_observed_at is null or public.monitoring_incidents.provider_observed_at<=excluded.provider_observed_at;
  end loop;
  return true;
end $$;

create function public.studio_update_incident(p_incident uuid,p_operation text,p_notes text,p_resolution text) returns text
language plpgsql security definer set search_path='' as $$
declare incident public.monitoring_incidents%rowtype;
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','engineer') then raise insufficient_privilege; end if;
  select * into incident from public.monitoring_incidents where id=p_incident for update;
  if not found or p_operation not in ('save','acknowledge','resolve') or length(p_notes)>6000 or length(p_resolution)>6000 then
    raise invalid_parameter_value;
  end if;
  if p_operation='resolve' and (incident.recovered_at is null or nullif(btrim(p_resolution),'') is null) then
    raise exception 'Recovery and resolution notes are required' using errcode='22023';
  end if;
  update public.monitoring_incidents set investigation_notes=p_notes,resolution_notes=p_resolution,
    status=case when p_operation='resolve' then 'resolved' when p_operation='acknowledge' and status='open' then 'investigating' else status end,
    acknowledged_at=case when p_operation='acknowledge' then coalesce(acknowledged_at,now()) else acknowledged_at end,
    acknowledged_by=case when p_operation='acknowledge' then coalesce(acknowledged_by,auth.uid()) else acknowledged_by end,
    closed_at=case when p_operation='resolve' then coalesce(closed_at,now()) else closed_at end
  where id=p_incident;
  return p_operation;
end $$;
create trigger incident_audit after insert or update on public.monitoring_incidents
  for each row execute function studio_private.record_audit();

revoke all on function public.studio_begin_monitor(uuid,boolean),public.studio_update_incident(uuid,text,text,text) from public,anon;
grant execute on function public.studio_begin_monitor(uuid,boolean),public.studio_update_incident(uuid,text,text,text) to authenticated;
revoke all on function public.studio_bind_monitor(uuid,text,text,text),public.studio_monitor_error(uuid,text),
 public.studio_provider_site(text),public.studio_observe_monitor(text,timestamptz,text,timestamptz,integer,boolean,integer,jsonb) from public,anon,authenticated;
grant execute on function public.studio_bind_monitor(uuid,text,text,text),public.studio_monitor_error(uuid,text),
 public.studio_provider_site(text),public.studio_observe_monitor(text,timestamptz,text,timestamptz,integer,boolean,integer,jsonb) to service_role;
