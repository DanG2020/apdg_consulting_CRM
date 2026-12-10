create table public.referral_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null default '', phone text not null default '', company text not null default '',
  code text not null unique default left(replace(gen_random_uuid()::text, '-', ''), 20)
    check (code ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  joined_on date not null default current_date,
  status text not null default 'active' check (status in ('active','paused','inactive')),
  notes text not null default '',
  check (btrim(email) <> '' or btrim(phone) <> '')
);

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.referral_partners(id),
  company_id uuid not null unique references public.companies(id),
  lead_id uuid, deal_id uuid,
  source text not null check (source in ('manual','website')),
  referred_at timestamptz not null default now(),
  attribution text not null check (attribution in ('manual','validated','existing','conflict')),
  status text not null default 'pending' check (status in ('estimated','pending','eligible','approved','paid','rejected','reversed')),
  approved_cents integer not null default 0 check (approved_cents >= 0),
  paid_cents integer not null default 0 check (paid_cents >= 0),
  paid_on date,
  notes text not null default '',
  foreign key (company_id,lead_id) references public.leads(company_id,id),
  foreign key (company_id,deal_id) references public.deals(company_id,id)
);

create table public.referral_inquiries (
  id uuid primary key,
  person text not null, business text not null default '', email text not null, phone text not null default '',
  website text not null default '', description text not null, service text not null default '',
  budget text not null default '', start_date date, intent text not null default '' check (intent in ('','partner')),
  industry text not null default '' check (industry in ('','restaurant','retail')),
  source_route text not null,
  partner_id uuid references public.referral_partners(id),
  attribution text not null check (attribution in ('direct','validated','unconfirmed','expired','conflict','duplicate')),
  received_at timestamptz not null default now(),
  company_id uuid references public.companies(id),
  referral_id uuid unique references public.referrals(id)
);
create index referral_inquiries_email_recent on public.referral_inquiries(lower(email), received_at desc);

create table public.referral_events (
  id uuid primary key default gen_random_uuid(),
  referral_id uuid not null references public.referrals(id),
  actor_id uuid not null references public.studio_members(user_id),
  kind text not null check (kind in ('registered','linked','eligible','rejected','receipt','refund','approved','paid')),
  amount_cents integer not null default 0,
  reference text, note text not null default '',
  created_at timestamptz not null default now(),
  unique (referral_id,reference)
);

do $$
declare name text;
begin
  foreach name in array array['referral_partners','referrals','referral_inquiries','referral_events'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from public, anon, authenticated',name);
    execute format('grant select on public.%I to authenticated',name);
    execute format('create policy referral_team_read on public.%I for select to authenticated using ((select studio_private.member_role()) in (''admin'',''sales''))',name);
  end loop;
end $$;

create trigger referral_partner_audit after insert or update on public.referral_partners
  for each row execute function studio_private.record_audit();
create trigger referral_inquiry_match_audit after update on public.referral_inquiries
  for each row execute function studio_private.record_audit();

create function public.studio_referral_code_active(p_code text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.referral_partners where code=p_code and status='active') $$;

create function public.studio_receive_inquiry(p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inquiry_id uuid := (p_data->>'reference')::uuid;
  candidate public.referral_partners;
  status text := 'direct';
  candidate_id uuid;
  arrived timestamptz := nullif(p_data->>'referralSeenAt','')::timestamptz;
  email_address text := lower(btrim(p_data->>'email'));
  demo text := coalesce(p_data->>'industry','');
  code_value text := nullif(p_data->>'referralCode','');
begin
  if demo not in ('','restaurant','retail') or email_address is null then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtext(email_address)::bigint);
  if exists(select 1 from public.referral_inquiries where id=inquiry_id) then return; end if;
  if code_value is not null then
    select * into candidate from public.referral_partners where code=code_value and referral_partners.status='active';
    status := 'unconfirmed';
    if arrived is null or arrived < now() - interval '30 days' or arrived > now() + interval '1 minute' then
      status := 'expired';
    elsif candidate.id is not null then
      if lower(candidate.email)=email_address
        or (candidate.phone <> '' and regexp_replace(candidate.phone,'[^0-9]','','g') =
            regexp_replace(coalesce(p_data->>'phone',''),'[^0-9]','','g')) then
        status := 'conflict';
      else
        status := 'validated';
        candidate_id := candidate.id;
      end if;
    end if;
  end if;
  if exists(select 1 from public.referral_inquiries
    where lower(email)=email_address and received_at >= now()-interval '30 days'
      and lower(business)=lower(coalesce(p_data->>'business',''))) then
    status := 'duplicate';
    candidate_id := null;
  end if;
  insert into public.referral_inquiries(id,person,business,email,phone,website,description,service,budget,start_date,intent,industry,source_route,partner_id,attribution)
  values(inquiry_id,p_data->>'name',coalesce(p_data->>'business',''),email_address,coalesce(p_data->>'phone',''),
    coalesce(p_data->>'website',''),p_data->>'description',coalesce(p_data->>'service',''),coalesce(p_data->>'budget',''),
    nullif(p_data->>'startDate','')::date,coalesce(p_data->>'intent',''),demo,
    case when demo<>'' then '/demos/'||demo when p_data->>'intent'='partner' then '/partners' else '/contact' end,
    candidate_id,status)
  on conflict(id) do nothing;
end $$;

create function studio_private.referral_collected(p_id uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select coalesce(sum(amount_cents),0) from public.referral_events where referral_id=p_id and kind in ('receipt','refund') $$;

create function studio_private.referral_conflict(p_company uuid, p_partner uuid, p_at timestamptz)
returns text language sql stable security definer set search_path = '' as $$
select case
  when exists(select 1 from public.referral_partners p cross join public.companies c
    where p.id=p_partner and c.id=p_company and p.company<>'' and lower(btrim(p.company))=lower(btrim(c.name)))
    or exists (select 1 from public.contacts c join public.referral_partners p on p.id=p_partner
      where c.company_id=p_company and ((p.email<>'' and lower(p.email)=lower(c.email))
        or (p.phone<>'' and regexp_replace(p.phone,'[^0-9]','','g')=regexp_replace(c.phone,'[^0-9]','','g'))))
    then 'conflict'
  when exists(select 1 from public.clients where company_id=p_company and created_at<p_at)
    or exists(select 1 from public.deals where company_id=p_company and created_at<p_at and stage<>'lost')
    or exists(select 1 from public.activities where company_id=p_company and occurred_at<p_at and kind in ('call','meeting','email'))
    then 'existing'
  else null end
$$;

create function public.studio_referrals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','sales') then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'partners', coalesce((select jsonb_agg(to_jsonb(p) order by p.name) from public.referral_partners p),'[]'),
    'referrals', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
      'eligible_cents',studio_private.referral_collected(r.id),
      'proposed_cents',(studio_private.referral_collected(r.id)+5)/10)
      order by r.referred_at desc) from public.referrals r),'[]'),
    'inquiries', coalesce((select jsonb_agg(i order by i.received_at desc)
      from (select * from public.referral_inquiries order by received_at desc limit 150) i),'[]'),
    'events', coalesce((select jsonb_agg(e order by e.created_at desc)
      from (select * from public.referral_events order by created_at desc limit 300) e),'[]')
  );
end $$;

create function public.studio_referral_command(p_op text,p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  role_name text := coalesce(studio_private.member_role(),'');
  row_id uuid := nullif(p_data->>'id','')::uuid;
  partner uuid := nullif(p_data->>'partner_id','')::uuid;
  company uuid := nullif(p_data->>'company_id','')::uuid;
  deal uuid := nullif(p_data->>'deal_id','')::uuid;
  inquiry_id uuid := nullif(p_data->>'inquiry_id','')::uuid;
  inquiry public.referral_inquiries;
  referral public.referrals;
  deal_row public.deals;
  referred timestamptz := now();
  source text := 'manual';
  attribution text := 'manual';
  note text := btrim(coalesce(p_data->>'note',p_data->>'notes',''));
  amount integer := coalesce((p_data->>'amount_cents')::integer,0);
  tx_reference text := nullif(lower(btrim(p_data->>'reference')),'');
  balance bigint;
  commission integer;
  new_commission bigint;
  payment_date date;
  manual_date date := nullif(p_data->>'referred_on','')::date;
begin
  if role_name not in ('admin','sales') or (p_op in ('approve','paid') and role_name<>'admin') then
    raise insufficient_privilege;
  end if;

  if p_op='partner-create' then
    insert into public.referral_partners(name,email,phone,company,notes)
    values(btrim(p_data->>'name'),lower(btrim(coalesce(p_data->>'email',''))),btrim(coalesce(p_data->>'phone','')),
      btrim(coalesce(p_data->>'company','')),note);
    return;
  elsif p_op='partner-status' then
    update public.referral_partners set status=p_data->>'status' where id=row_id;
    if not found then raise invalid_parameter_value; end if;
    return;
  elsif p_op='inquiry-link' then
    update public.referral_inquiries set company_id=company
      where id=row_id and company is not null and company_id is null;
    if not found then raise exception 'The inquiry is already matched or unavailable.' using errcode='22023'; end if;
    return;
  elsif p_op='register' then
    if inquiry_id is not null then
      select * into inquiry from public.referral_inquiries where id=inquiry_id for update;
      if not found or inquiry.referral_id is not null or inquiry.attribution <> 'validated'
        or inquiry.partner_id is distinct from partner or (inquiry.company_id is not null and inquiry.company_id<>company) then
        raise exception 'This inquiry cannot be used for automatic matching.' using errcode='22023';
      end if;
      referred := inquiry.received_at;
      source := 'website';
      attribution := 'validated';
    elsif manual_date is not null then
      if manual_date>(now() at time zone 'America/Toronto')::date or note='' then
        raise exception 'Provide a valid introduction date and a note documenting the introduction.' using errcode='22023';
      end if;
      referred := least(now(),((manual_date+1)::timestamp at time zone 'America/Toronto') - interval '1 microsecond');
    end if;
    perform 1 from public.referral_partners where id=partner and status='active' for share;
    if not found then raise exception 'Choose an active partner.' using errcode='22023'; end if;
    if deal is not null and not exists(select 1 from public.deals where id=deal and company_id=company) then
      raise exception 'The deal must belong to the selected company.' using errcode='22023';
    end if;
    attribution := coalesce(studio_private.referral_conflict(company,partner,referred),attribution);
    insert into public.referrals(partner_id,company_id,lead_id,deal_id,source,referred_at,attribution,status,notes)
    values(partner,company,(select id from public.leads where company_id=company),deal,source,referred,attribution,
      case when attribution in ('existing','conflict') then 'pending' else 'estimated' end,note)
    returning id into row_id;
    if inquiry_id is not null then update public.referral_inquiries set referral_id=row_id,company_id=company where id=inquiry_id; end if;
    p_op := 'registered';
  else
    select * into referral from public.referrals where id=row_id for update;
    if not found then raise invalid_parameter_value; end if;
    select * into deal_row from public.deals where id=referral.deal_id for share;
    balance := studio_private.referral_collected(row_id);
    if p_op='link' then
      if referral.status not in ('estimated','pending','eligible') or balance<>0 or exists(
        select 1 from public.referral_events where referral_id=row_id and kind in ('receipt','refund','approved')) then
        raise exception 'The deal cannot change after collection or approval.' using errcode='22023';
      end if;
      select * into deal_row from public.deals where id=deal and company_id=referral.company_id;
      if not found then raise exception 'The deal must belong to the referred company.' using errcode='22023'; end if;
      update public.referrals set deal_id=deal,lead_id=coalesce(deal_row.lead_id,lead_id) where id=row_id;
      p_op := 'linked';
    elsif p_op='eligible' then
      if note='' or referral.status not in ('estimated','pending') or referral.attribution in ('existing','conflict')
        or studio_private.referral_conflict(referral.company_id,referral.partner_id,referral.referred_at) is not null then
        raise exception 'This referral cannot be marked eligible. Review the attribution and provide a reason.' using errcode='22023';
      end if;
      update public.referrals set status='eligible' where id=row_id;
    elsif p_op='reject' then
      if note='' or referral.status not in ('estimated','pending','eligible') or balance<>0 then
        raise exception 'Reject only an unpaid, unapproved referral with no collected balance and a reason.' using errcode='22023';
      end if;
      update public.referrals set status='rejected' where id=row_id;
      p_op := 'rejected';
    elsif p_op in ('receipt','refund') then
      if amount not between 1 and 1000000000 or tx_reference is null or note=''
        or referral.status not in ('eligible','approved','paid','reversed')
        or (p_op='receipt' and (deal_row.stage is distinct from 'won' or balance+amount>1000000000))
        or (p_op='refund' and amount>balance) then
        raise exception 'Record a unique payment reference and valid adjustment against eligible collected revenue on a won deal.' using errcode='22023';
      end if;
      if p_op='refund' then amount := -amount; end if;
      new_commission := (balance+amount+5)/10;
      update public.referrals set approved_cents=0,status=case
        when new_commission<referral.paid_cents then 'reversed'
        when new_commission=referral.paid_cents and referral.paid_cents>0 then 'paid'
        else 'eligible' end where id=row_id;
    elsif p_op='approve' then
      if referral.status <> 'eligible' or deal_row.stage is distinct from 'won' or note=''
        or studio_private.referral_conflict(referral.company_id,referral.partner_id,referral.referred_at) is not null
        or ((balance+5)/10)<=referral.paid_cents then
        raise exception 'Approval requires an eligible introduction, a won deal, collected revenue and a reason.' using errcode='22023';
      end if;
      commission := ((balance+5)/10)::integer-referral.paid_cents;
      amount := commission;
      update public.referrals set status='approved',approved_cents=commission where id=row_id;
      p_op := 'approved';
    elsif p_op='paid' then
      payment_date := (p_data->>'paid_on')::date;
      if referral.status<>'approved' or referral.approved_cents<>((balance+5)/10)-referral.paid_cents
        or deal_row.stage is distinct from 'won'
        or studio_private.referral_conflict(referral.company_id,referral.partner_id,referral.referred_at) is not null
        or payment_date is null or payment_date>current_date or note='' then
        raise exception 'Payment requires current approval, a valid payment date and a manual payment record.' using errcode='22023';
      end if;
      amount := referral.approved_cents;
      update public.referrals set status='paid',paid_cents=paid_cents+amount,approved_cents=0,paid_on=payment_date where id=row_id;
    else
      raise invalid_parameter_value;
    end if;
  end if;
  insert into public.referral_events(referral_id,actor_id,kind,amount_cents,reference,note)
  values(row_id,auth.uid(),p_op,amount,tx_reference,note);
end $$;

revoke all on function public.studio_referral_code_active(text), public.studio_receive_inquiry(jsonb) from public, anon, authenticated;
grant execute on function public.studio_referral_code_active(text), public.studio_receive_inquiry(jsonb) to service_role;
revoke all on function public.studio_referrals(),public.studio_referral_command(text,jsonb) from public,anon;
grant execute on function public.studio_referrals(),public.studio_referral_command(text,jsonb) to authenticated;
revoke all on function studio_private.referral_conflict(uuid,uuid,timestamptz),studio_private.referral_collected(uuid) from public;
