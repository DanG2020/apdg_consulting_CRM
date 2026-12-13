create table studio_private.inquiry_email_alerts (
  inquiry_id uuid primary key references public.referral_inquiries(id) on delete cascade,
  first_attempt_at timestamptz,
  lease_until timestamptz,
  lease_id uuid,
  provider_id text,
  sent_at timestamptz
);

alter table studio_private.inquiry_email_alerts enable row level security;
revoke all on table studio_private.inquiry_email_alerts from public, anon, authenticated, service_role;

create function public.studio_receive_inquiry_with_alert(p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.studio_receive_inquiry(p_data);
  insert into studio_private.inquiry_email_alerts(inquiry_id)
  select id from public.referral_inquiries
  where id = (p_data->>'reference')::uuid and intent = '' and archived_at is null
  on conflict (inquiry_id) do nothing;
end $$;

create function public.studio_inquiry_alert(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  reference uuid := (p_data->>'reference')::uuid;
  operation text := p_data->>'action';
  alert studio_private.inquiry_email_alerts;
  saved public.referral_inquiries;
  partner_name text;
  message_id text := nullif(btrim(p_data->>'providerId'), '');
  at_time timestamptz := clock_timestamp();
begin
  if operation is null or operation not in ('claim', 'sent', 'release') then raise invalid_parameter_value; end if;
  select * into alert from studio_private.inquiry_email_alerts where inquiry_id = reference for update;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;
  if alert.sent_at is not null then return jsonb_build_object('state', 'sent'); end if;

  if operation = 'claim' then
    if alert.lease_until > at_time then return jsonb_build_object('state', 'busy'); end if;
    -- Resend deduplicates for 24 hours. Leave an hour of margin before allowing another attempt.
    if alert.first_attempt_at <= at_time - interval '23 hours' then
      return jsonb_build_object('state', 'expired');
    end if;
    select * into saved from public.referral_inquiries where id = reference and archived_at is null;
    if not found then return jsonb_build_object('state', 'unavailable'); end if;
    select name into partner_name from public.referral_partners where id = saved.partner_id;
    update studio_private.inquiry_email_alerts
    set first_attempt_at = coalesce(first_attempt_at, at_time),
        lease_until = at_time + interval '2 minutes',
        lease_id = gen_random_uuid()
    where inquiry_id = reference returning * into alert;
    return jsonb_build_object(
      'state', 'claimed', 'lease', alert.lease_id,
      'inquiry', jsonb_build_object(
        'name', saved.person, 'email', saved.email, 'business', saved.business, 'phone', saved.phone,
        'website', saved.website, 'description', saved.description, 'service', saved.service,
        'budget', saved.budget, 'startDate', saved.start_date, 'industry', saved.industry,
        'attribution', saved.attribution, 'partner', partner_name, 'receivedAt', saved.received_at
      )
    );
  end if;

  if alert.lease_id is null or alert.lease_id is distinct from (p_data->>'lease')::uuid then
    return jsonb_build_object('state', 'stale');
  end if;
  if operation = 'sent' and (message_id is null or length(message_id) > 128) then raise invalid_parameter_value; end if;
  update studio_private.inquiry_email_alerts
  set lease_id = null, lease_until = null,
      sent_at = case when operation = 'sent' then at_time end,
      provider_id = case when operation = 'sent' then message_id end
  where inquiry_id = reference;
  return jsonb_build_object('state', case when operation = 'sent' then 'sent' else 'released' end);
end $$;

revoke all on function public.studio_receive_inquiry_with_alert(jsonb), public.studio_inquiry_alert(jsonb) from public, anon, authenticated;
grant execute on function public.studio_receive_inquiry_with_alert(jsonb), public.studio_inquiry_alert(jsonb) to service_role;
