alter table public.referral_inquiries
  add column archived_at timestamptz,
  add constraint referral_inquiry_archive_unmatched
    check (archived_at is null or (company_id is null and referral_id is null));

create function public.studio_set_inquiry_archive(p_id uuid, p_archive boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inquiry public.referral_inquiries;
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','sales') then
    raise insufficient_privilege;
  end if;

  select * into inquiry from public.referral_inquiries where id = p_id for update;
  if not found or p_archive is null or inquiry.company_id is not null or inquiry.referral_id is not null then
    raise exception 'Only an unmatched website inquiry can be archived or restored.' using errcode = '22023';
  end if;

  if p_archive <> (inquiry.archived_at is not null) then
    update public.referral_inquiries set archived_at = case when p_archive then now() else null end
      where id = p_id;
  end if;
  return p_id;
end $$;

revoke all on function public.studio_set_inquiry_archive(uuid,boolean) from public, anon;
grant execute on function public.studio_set_inquiry_archive(uuid,boolean) to authenticated;

create or replace function public.studio_referrals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','sales') then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'partners', coalesce((select jsonb_agg(to_jsonb(p) order by p.name) from public.referral_partners p),'[]'),
    'referrals', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
      'eligible_cents',studio_private.referral_collected(r.id),
      'proposed_cents',(studio_private.referral_collected(r.id)+5)/10)
      order by r.referred_at desc) from public.referrals r),'[]'),
    'inquiries', coalesce((select jsonb_agg(i order by i.received_at desc, i.id)
      from (select * from public.referral_inquiries where archived_at is null
        order by received_at desc, id limit 150) i),'[]'),
    'archived_inquiries', coalesce((select jsonb_agg(i order by i.archived_at desc, i.id)
      from public.referral_inquiries i where i.archived_at is not null),'[]'),
    'events', coalesce((select jsonb_agg(e order by e.created_at desc)
      from (select * from public.referral_events order by created_at desc limit 300) e),'[]')
  );
end $$;
