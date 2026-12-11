-- Keep past payout records intact while requiring evidence on new payouts.
alter table public.referral_events
  add constraint referral_events_paid_requires_reference
    check (kind <> 'paid' or (reference is not null and btrim(reference) <> ''))
    not valid;
