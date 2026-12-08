create schema if not exists studio_private;
revoke all on schema studio_private from public;
grant usage on schema studio_private to authenticated;

create table public.studio_members (
  user_id uuid primary key references auth.users(id),
  display_name text not null check (length(btrim(display_name)) between 1 and 100),
  role text not null check (role in ('admin','sales','engineer','viewer')),
  active boolean not null default true
);

create function studio_private.member_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.studio_members where user_id = auth.uid() and active $$;
revoke all on function studio_private.member_role() from public;
grant execute on function studio_private.member_role() to authenticated;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  industry text not null default '', category text not null default '',
  city text not null default '', region text not null default '', province text not null default 'ON',
  website text not null default '' check (website = '' or website ~* '^https?://[^/[:space:]]+'),
  company_size text not null default '',
  source text not null default '', source_urls text[] not null default '{}',
  researched_on date, verified_at timestamptz,
  verification text not null default 'unverified' check (verification in ('unverified','partial','verified')),
  owner_id uuid references public.studio_members(user_id),
  notes text not null default '', tags text[] not null default '{}',
  ecommerce text not null default 'unknown' check (ecommerce in ('unknown','observed','not_observed')),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  coordinate_source text not null default '',
  created_at timestamptz not null default now(),
  check ((latitude is null and longitude is null) or (latitude is not null and longitude is not null and coordinate_source ~* '^https?://')),
  check (verification <> 'verified' or (verified_at is not null and cardinality(source_urls) > 0))
);
create unique index company_name_city on public.companies (lower(regexp_replace(btrim(name), '\s+', ' ', 'g')), lower(btrim(city)));
create unique index company_website_host on public.companies (regexp_replace(lower(split_part(split_part(split_part(regexp_replace(website,'^https?://','','i'), '/', 1),'?',1),'#',1)), '^www\.', '')) where website <> '';

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null check (length(btrim(name)) between 1 and 160), role text not null default '',
  email text not null default '', phone text not null default '',
  preferred_channel text not null default 'none' check (preferred_channel in ('none','email','phone','meeting')),
  source text not null default '', eligibility_notes text not null default '',
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create unique index contact_company_email on public.contacts (company_id, lower(btrim(email))) where email <> '';

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id),
  problem text not null default '', evidence text not null default '', possible_service text not null default '',
  discovery_questions text not null default '',
  confidence text not null default 'unknown' check (confidence in ('unknown','low','medium','high')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  contactability text not null default 'unknown' check (contactability in ('unknown','channel_found','reviewed','do_not_contact')),
  created_at timestamptz not null default now(),
  unique (company_id,id)
);

create table public.support_plans (
  id text primary key, name text not null, starting_cents integer not null check (starting_cents >= 0),
  proposed_terms jsonb not null default '{}'
);
insert into public.support_plans values
  ('essential','Essential Care',7900,'{"coverage":"Basic availability and TLS checks; agreed maintenance","included_minutes":15,"initial_reply":"2 business days"}'),
  ('business','Business Care',14900,'{"coverage":"Agreed form or storefront checks, maintenance and reporting","included_minutes":30,"initial_reply":"2 business days"}'),
  ('partner','Technology Partner',34900,'{"coverage":"Agreed application checks, incident coordination and reviews","included_minutes":120,"initial_reply":"1 business day","starts_at":true}');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id),
  primary_contact_id uuid,
  owner_id uuid references public.studio_members(user_id),
  contract_url text not null default '',
  support_plan_id text references public.support_plans(id),
  support_start date, renewal_on date, support_terms text not null default '',
  created_at timestamptz not null default now(),
  foreign key (company_id, primary_contact_id) references public.contacts(company_id,id),
  unique (company_id,id),
  check (renewal_on is null or support_start is null or renewal_on >= support_start)
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  lead_id uuid unique,
  primary_contact_id uuid, client_id uuid,
  title text not null check (length(btrim(title)) between 1 and 160),
  owner_id uuid references public.studio_members(user_id),
  stage text not null default 'discovered' check (stage in ('discovered','researched','contacted','discovery','qualified','proposal','won','lost')),
  value_cents integer not null default 0 check (value_cents between 0 and 1000000000),
  next_action text not null check (length(btrim(next_action)) between 1 and 300),
  follow_up_on date, lost_reason text not null default '',
  created_at timestamptz not null default now(),
  foreign key (company_id, primary_contact_id) references public.contacts(company_id,id),
  foreign key (company_id, lead_id) references public.leads(company_id,id),
  foreign key (company_id, client_id) references public.clients(company_id,id),
  unique (company_id,id),
  check (stage <> 'lost' or length(btrim(lost_reason)) > 0)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  name text not null check (length(btrim(name)) between 1 and 160),
  description text not null default '', scope text not null default '',
  owner_id uuid references public.studio_members(user_id),
  stage text not null default 'discovery' check (stage in ('discovery','scoped','approved','development','testing','launched','support')),
  due_on date, document_url text not null default '', communication_notes text not null default '',
  created_at timestamptz not null default now(),
  unique (client_id,id)
);
create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  title text not null check (length(btrim(title)) between 1 and 160),
  due_on date, completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id), project_id uuid,
  name text not null check (length(btrim(name)) between 1 and 160),
  url text not null check (url ~* '^https?://[^/[:space:]]+'), hosting text not null default '',
  tech_stack text not null default '', domain_owner text not null default '', health_url text not null default '',
  monitoring_provider text not null default 'unassigned' check (monitoring_provider in ('unassigned','better_stack','uptime_robot','uptime_kuma')),
  monitoring_state text not null default 'planned' check (monitoring_state in ('planned','external')),
  provider_monitor_id text not null default '', expected_text text not null default '',
  tls_check boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (client_id, project_id) references public.projects(client_id,id),
  unique (client_id, url)
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  contact_id uuid, deal_id uuid, project_id uuid references public.projects(id),
  kind text not null check (kind in ('call','meeting','email','note')),
  body text not null check (length(btrim(body)) between 1 and 6000),
  occurred_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references public.studio_members(user_id),
  created_at timestamptz not null default now(),
  foreign key (company_id, contact_id) references public.contacts(company_id,id),
  foreign key (company_id, deal_id) references public.deals(company_id,id)
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  deal_id uuid, project_id uuid references public.projects(id),
  title text not null check (length(btrim(title)) between 1 and 160),
  description text not null default '', due_on date not null,
  owner_id uuid references public.studio_members(user_id),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (company_id, deal_id) references public.deals(company_id,id)
);
create table public.saved_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.studio_members(user_id),
  name text not null check (length(btrim(name)) between 1 and 100),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'object' and octet_length(criteria::text) < 8000),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.studio_members(user_id), entity text not null, entity_id uuid not null,
  operation text not null, old_stage text, new_stage text, lost_reason text,
  created_at timestamptz not null default now()
);

create function studio_private.record_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'deals' and tg_op = 'UPDATE' then
    if old.stage is distinct from new.stage then
      insert into public.audit_events(actor_id,entity,entity_id,operation,old_stage,new_stage,lost_reason)
      values (auth.uid(),tg_table_name,new.id,'stage',old.stage,new.stage,nullif(new.lost_reason,''));
      return new;
    end if;
  end if;
  insert into public.audit_events(actor_id,entity,entity_id,operation)
  values (auth.uid(),tg_table_name,new.id,lower(tg_op));
  return new;
end $$;
revoke all on function studio_private.record_audit() from public;

do $$
declare tbl text;
begin
  foreach tbl in array array['studio_members','companies','contacts','leads','deals','clients','projects','sites','milestones','activities','tasks','saved_profiles','support_plans','audit_events'] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on public.%I from anon, authenticated, public', tbl);
    execute format('grant select on public.%I to authenticated', tbl);
    if tbl not in ('saved_profiles','studio_members') then
      execute format('create policy member_read on public.%I for select to authenticated using ((select studio_private.member_role()) is not null)', tbl);
    end if;
  end loop;
  foreach tbl in array array['companies','contacts','leads','deals','clients','projects','sites','milestones','activities','tasks','saved_profiles'] loop
    execute format('create trigger capture_audit after insert or update on public.%I for each row execute function studio_private.record_audit()', tbl);
  end loop;
  foreach tbl in array array['companies','contacts','leads','deals','clients'] loop
    execute format('create policy sales_update on public.%I for update to authenticated using ((select studio_private.member_role()) in (''admin'',''sales'')) with check ((select studio_private.member_role()) in (''admin'',''sales''))', tbl);
  end loop;
  foreach tbl in array array['projects','sites','milestones','tasks'] loop
    execute format('grant insert, update on public.%I to authenticated', tbl);
    execute format('create policy team_write on public.%I for all to authenticated using ((select studio_private.member_role()) in (''admin'',''sales'',''engineer'')) with check ((select studio_private.member_role()) in (''admin'',''sales'',''engineer''))', tbl);
  end loop;
end $$;
create policy active_members_read on public.studio_members for select to authenticated using (active and (select studio_private.member_role()) is not null);
grant insert, update on public.companies, public.contacts to authenticated;
create policy company_create on public.companies for insert to authenticated with check ((select studio_private.member_role()) in ('admin','sales'));
create policy contact_create on public.contacts for insert to authenticated with check ((select studio_private.member_role()) in ('admin','sales'));
grant update (problem,evidence,possible_service,discovery_questions,confidence,priority,contactability) on public.leads to authenticated;
grant update (title,owner_id,stage,value_cents,next_action,follow_up_on,lost_reason,primary_contact_id) on public.deals to authenticated;
grant update (primary_contact_id,owner_id,contract_url,support_plan_id,support_start,renewal_on,support_terms) on public.clients to authenticated;
grant insert (company_id,contact_id,deal_id,project_id,kind,body,occurred_at) on public.activities to authenticated;
create policy activity_add on public.activities for insert to authenticated with check (created_by = auth.uid() and (select studio_private.member_role()) in ('admin','sales','engineer'));
grant insert (name,criteria), delete on public.saved_profiles to authenticated;
create policy own_profile on public.saved_profiles for all to authenticated using (owner_id = auth.uid() and (select studio_private.member_role()) is not null) with check (owner_id = auth.uid() and (select studio_private.member_role()) in ('admin','sales','engineer'));

create function public.studio_create_lead(p_company uuid, p_title text, p_owner uuid, p_next text, p_due date, p_value integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_lead uuid; new_deal uuid;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  insert into public.leads(company_id) values (p_company) returning id into new_lead;
  insert into public.deals(company_id,lead_id,title,owner_id,next_action,follow_up_on,value_cents)
  values (p_company,new_lead,p_title,p_owner,p_next,p_due,p_value) returning id into new_deal;
  return new_deal;
end $$;

create function public.studio_import_lead(p_row jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare company uuid;
begin
  insert into public.companies(name,industry,category,city,region,province,website,source,source_urls,researched_on,verified_at,verification,notes,owner_id)
  values (p_row->>'name',coalesce(p_row->>'industry',''),coalesce(p_row->>'category',''),coalesce(p_row->>'city',''),coalesce(p_row->>'region',''),coalesce(p_row->>'province','ON'),coalesce(p_row->>'website',''),coalesce(nullif(p_row->>'source',''),'CSV import'),
  case when coalesce(p_row->>'source_url','') = '' then array[]::text[] else array[p_row->>'source_url'] end,
  nullif(p_row->>'researched_on','')::date,nullif(p_row->>'verified_at','')::timestamptz,
  case when coalesce(p_row->>'verified_at','') <> '' then 'verified' else 'unverified' end,coalesce(p_row->>'notes',''),auth.uid())
  returning id into company;
  return public.studio_create_lead(company,p_row->>'name',auth.uid(),'Review sources and qualify',null,0);
end $$;

create function public.studio_convert_deal(p_deal uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare item public.deals%rowtype; target uuid;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into item from public.deals where id = p_deal for update;
  if not found or item.stage <> 'won' then raise exception 'Only won deals can be converted' using errcode = '22023'; end if;
  if item.client_id is not null then return item.client_id; end if;
  insert into public.clients(company_id,primary_contact_id,owner_id)
  values (item.company_id,item.primary_contact_id,item.owner_id)
  on conflict (company_id) do nothing returning id into target;
  if target is null then select id into target from public.clients where company_id = item.company_id; end if;
  update public.deals set client_id = target where id = p_deal;
  return target;
end $$;

revoke all on function public.studio_create_lead(uuid,text,uuid,text,date,integer), public.studio_import_lead(jsonb), public.studio_convert_deal(uuid) from public, anon;
grant execute on function public.studio_create_lead(uuid,text,uuid,text,date,integer), public.studio_import_lead(jsonb), public.studio_convert_deal(uuid) to authenticated;

create function public.studio_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'members', coalesce((select jsonb_agg(m order by display_name) from public.studio_members m),'[]'),
    'companies', coalesce((select jsonb_agg(c order by name) from public.companies c),'[]'),
    'contacts', coalesce((select jsonb_agg(c order by name) from public.contacts c),'[]'),
    'leads', coalesce((select jsonb_agg(l order by created_at desc) from public.leads l),'[]'),
    'deals', coalesce((select jsonb_agg(d order by created_at desc) from public.deals d),'[]'),
    'clients', coalesce((select jsonb_agg(c order by created_at desc) from public.clients c),'[]'),
    'projects', coalesce((select jsonb_agg(p order by created_at desc) from public.projects p),'[]'),
    'milestones', coalesce((select jsonb_agg(m order by due_on nulls last) from public.milestones m),'[]'),
    'sites', coalesce((select jsonb_agg(s order by created_at desc) from public.sites s),'[]'),
    'tasks', coalesce((select jsonb_agg(t order by due_on, created_at desc) from public.tasks t),'[]'),
    'activities', coalesce((select jsonb_agg(a order by occurred_at desc) from public.activities a),'[]'),
    'profiles', coalesce((select jsonb_agg(f order by name) from public.saved_profiles f),'[]'),
    'plans', coalesce((select jsonb_agg(p order by starting_cents) from public.support_plans p),'[]'),
    'audit', coalesce((select jsonb_agg(a order by created_at desc) from (select * from public.audit_events order by created_at desc limit 250) a),'[]')
  )
$$;
revoke all on function public.studio_snapshot() from public, anon;
grant execute on function public.studio_snapshot() to authenticated;

create index deal_stage_follow_up on public.deals(stage,follow_up_on);
create index task_queue on public.tasks(completed,due_on);
create index activity_company_time on public.activities(company_id,occurred_at desc);
create index project_client on public.projects(client_id);
create index site_client on public.sites(client_id);
