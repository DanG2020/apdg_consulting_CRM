alter table public.companies
  add column prospect_archived_at timestamptz,
  add column do_not_contact_at timestamptz;

alter table public.activities add column outreach_request_id uuid unique;
alter table public.tasks add column call_activity_id uuid unique references public.activities(id);
create index tasks_open_call_follow_up on public.tasks(company_id)
  where call_activity_id is not null and not completed;

create function public.studio_set_prospect_outreach(p_company uuid, p_action text, p_phone text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  company public.companies%rowtype;
  phone text := btrim(coalesce(p_phone, ''));
  note text := btrim(coalesce(p_note, ''));
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into company from public.companies where id = p_company for no key update;
  if not found or p_action is null or length(phone) > 80 or length(note) > 2000 then raise invalid_parameter_value; end if;

  case p_action
    when 'archive' then
      if company.prospect_archived_at is null then
        update public.companies set prospect_archived_at = now() where id = p_company;
      end if;
    when 'restore' then
      if company.prospect_archived_at is not null then
        update public.companies set prospect_archived_at = null where id = p_company;
      end if;
    when 'do-not-contact' then
      if company.do_not_contact_at is null then
        update public.companies set do_not_contact_at = now() where id = p_company;
        insert into public.activities(company_id, kind, body)
        values (p_company, 'note', concat_ws(E'\n', 'Do not contact recorded',
          case when phone <> '' then 'Phone: ' || phone end, nullif(note, '')));
      end if;
    else raise invalid_parameter_value;
  end case;
  return p_company;
end $$;

create function public.studio_log_prospect_call(
  p_company uuid, p_request uuid, p_outcome text, p_note text, p_due date, p_next text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  company public.companies%rowtype;
  call_id uuid;
  note text := btrim(coalesce(p_note, ''));
  next_action text := btrim(coalesce(p_next, ''));
  outcome text := case p_outcome
    when 'connected' then 'Spoke with someone'
    when 'voicemail' then 'Left voicemail'
    when 'no-answer' then 'No answer'
    when 'not-interested' then 'Not interested'
    when 'wrong-number' then 'Wrong number'
  end;
begin
  if coalesce(studio_private.member_role(), '') not in ('admin','sales') then raise insufficient_privilege; end if;
  select * into company from public.companies where id = p_company for no key update;
  if not found or p_request is null then raise invalid_parameter_value; end if;

  select id into call_id from public.activities
  where company_id = p_company and outreach_request_id = p_request and created_by = auth.uid();
  if found then return call_id; end if;

  if company.prospect_archived_at is not null or company.do_not_contact_at is not null
    or exists (select 1 from public.leads where company_id = p_company and contactability = 'do_not_contact') then
    raise exception using errcode = 'PT409', message = 'This prospect is archived or marked Do not contact.';
  end if;
  if outcome is null or length(note) > 5000 or length(next_action) > 160
    or (p_due is null and next_action <> '')
    or (p_due is not null and (not isfinite(p_due) or p_due < (now() at time zone 'America/Toronto')::date))
    then raise invalid_parameter_value; end if;

  insert into public.activities(company_id, kind, body, outreach_request_id)
  values (p_company, 'call', concat_ws(E'\n', outcome, nullif(note, '')), p_request) returning id into call_id;

  update public.tasks set completed = true
  where company_id = p_company and call_activity_id is not null and not completed;

  if p_due is not null then
    insert into public.tasks(company_id, title, due_on, owner_id, call_activity_id)
    values (p_company, coalesce(nullif(next_action, ''), 'Call back'), p_due, auth.uid(), call_id);
  end if;
  return call_id;
end $$;

revoke all on function public.studio_set_prospect_outreach(uuid,text,text,text),
  public.studio_log_prospect_call(uuid,uuid,text,text,date,text) from public, anon;
grant execute on function public.studio_set_prospect_outreach(uuid,text,text,text),
  public.studio_log_prospect_call(uuid,uuid,text,text,date,text) to authenticated;
