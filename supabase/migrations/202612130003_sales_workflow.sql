alter table public.referral_inquiries
  add column triage_task_id uuid unique references public.tasks(id),
  add constraint referral_inquiry_triage_matched check (triage_task_id is null or company_id is not null);

create index sales_inbox_pending on public.referral_inquiries(received_at, id)
  where archived_at is null and intent = '' and triage_task_id is null;

alter table public.deals add column creation_request_id uuid unique;

create function public.studio_sales_inbox() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'pending_count', (
      select count(*) from public.referral_inquiries
      where archived_at is null and intent = '' and triage_task_id is null
    ),
    'pending', coalesce((
      select jsonb_agg(i order by i.received_at, i.id)
      from (
        select r.*, p.name as partner_name
        from public.referral_inquiries r left join public.referral_partners p on p.id = r.partner_id
        where r.archived_at is null and r.intent = '' and r.triage_task_id is null
        order by r.received_at, r.id limit 50
      ) i
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(i order by i.qualified_at desc, i.id)
      from (
        select r.*, p.name as partner_name, t.created_at as qualified_at
        from public.referral_inquiries r
        join public.tasks t on t.id = r.triage_task_id
        left join public.referral_partners p on p.id = r.partner_id
        order by t.created_at desc, r.id limit 10
      ) i
    ), '[]'::jsonb)
  );
$$;

create function public.studio_triage_inquiry(
  p_inquiry uuid, p_company uuid, p_company_name text, p_owner uuid, p_due date, p_next text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inquiry public.referral_inquiries%rowtype;
  company uuid;
  contact uuid;
  follow_up uuid;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into inquiry from public.referral_inquiries where id = p_inquiry for update;
  if not found or inquiry.archived_at is not null or inquiry.intent <> '' then raise invalid_parameter_value; end if;
  if inquiry.triage_task_id is not null then return inquiry.company_id; end if;
  if p_due is null or not exists (select 1 from public.studio_members where user_id = p_owner and active and role in ('sales','admin'))
    then raise invalid_parameter_value; end if;
  if inquiry.company_id is not null and p_company is not null and p_company <> inquiry.company_id
    then raise invalid_parameter_value; end if;

  company := coalesce(inquiry.company_id, p_company);
  if company is null then
    insert into public.companies(name, industry, website, owner_id, source)
    values (btrim(p_company_name), initcap(inquiry.industry), inquiry.website, p_owner, 'Website inquiry')
    returning id into company;
  end if;

  insert into public.contacts(company_id, name, email, phone, source)
  values (company, inquiry.person, inquiry.email, inquiry.phone, 'Website inquiry')
  on conflict (company_id, lower(btrim(email))) where email <> '' do nothing returning id into contact;
  if contact is null then
    select id into contact from public.contacts
    where company_id = company and lower(btrim(email)) = lower(btrim(inquiry.email));
  end if;

  insert into public.activities(company_id, contact_id, kind, body, occurred_at)
  values (company, contact, 'note', 'Website inquiry' || E'\n\n' || inquiry.description, inquiry.received_at);

  insert into public.tasks(company_id, title, due_on, owner_id)
  values (company, btrim(p_next), p_due, p_owner) returning id into follow_up;

  update public.referral_inquiries set company_id = company, triage_task_id = follow_up where id = p_inquiry;
  return company;
end $$;

create function public.studio_add_opportunity(
  p_company uuid, p_title text, p_owner uuid, p_next text, p_due date, p_value integer, p_request uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  lead uuid;
  opportunity uuid;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  perform 1 from public.companies where id = p_company for no key update;
  if not found or p_request is null then raise invalid_parameter_value; end if;

  select id into opportunity from public.deals where company_id = p_company and creation_request_id = p_request;
  if found then return opportunity; end if;

  insert into public.leads(company_id) values (p_company) on conflict (company_id) do nothing;
  select l.id into lead from public.leads l where l.company_id = p_company
    and not exists (select 1 from public.deals where lead_id = l.id);

  insert into public.deals(company_id, lead_id, title, owner_id, next_action, follow_up_on, value_cents, creation_request_id)
  values (p_company, lead, btrim(p_title), p_owner, btrim(p_next), p_due, p_value, p_request)
  returning id into opportunity;
  return opportunity;
end $$;

create function public.studio_finish_follow_up(p_id uuid, p_title text, p_due date, p_owner uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  item public.tasks%rowtype;
  workspace_role text := coalesce(studio_private.member_role(), '');
begin
  if workspace_role not in ('admin','sales','engineer') then raise insufficient_privilege; end if;
  select * into item from public.tasks where id = p_id for update;
  if not found then raise invalid_parameter_value; end if;
  if item.completed then return item.id; end if;

  if p_title is not null then
    if p_due is null or not exists (select 1 from public.studio_members where user_id = p_owner and active and role <> 'viewer')
      then raise invalid_parameter_value; end if;
    insert into public.tasks(company_id, deal_id, project_id, title, due_on, owner_id)
    values (item.company_id, item.deal_id, item.project_id, btrim(p_title), p_due, p_owner);
  end if;

  if workspace_role in ('admin','sales') and item.deal_id is not null then
    update public.deals
    set follow_up_on = case when p_title is null then null else p_due end,
        next_action = coalesce(btrim(p_title), next_action)
    where id = item.deal_id and stage not in ('won','lost')
      and follow_up_on = item.due_on and next_action = item.title;
  end if;

  update public.tasks set completed = true where id = item.id;
  return item.id;
end $$;

revoke all on function public.studio_sales_inbox(), public.studio_triage_inquiry(uuid,uuid,text,uuid,date,text),
  public.studio_add_opportunity(uuid,text,uuid,text,date,integer,uuid), public.studio_finish_follow_up(uuid,text,date,uuid) from public, anon;
grant execute on function public.studio_sales_inbox(), public.studio_triage_inquiry(uuid,uuid,text,uuid,date,text),
  public.studio_add_opportunity(uuid,text,uuid,text,date,integer,uuid), public.studio_finish_follow_up(uuid,text,date,uuid) to authenticated;
