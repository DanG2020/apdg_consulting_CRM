alter table public.referral_inquiries
  drop constraint referral_inquiries_industry_check,
  add constraint referral_inquiries_industry_check
    check (industry in ('', 'restaurant', 'retail', 'clinic'));

-- Keep the service-only intake permissions and existing attribution rules.
create or replace function public.studio_receive_inquiry(p_data jsonb) returns void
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
  if demo not in ('','restaurant','retail','clinic') or email_address is null then raise invalid_parameter_value; end if;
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
