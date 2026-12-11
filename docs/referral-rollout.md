# Referral pilot setup

APDG Studio provides the private **Sales → Referral Partners** workspace. It provides a private inquiry inbox and keeps introductions tied to existing company, lead and deal rows. A website inquiry is stored before Studio acknowledges the submission. Sales can create or select a company through the regular CRM, register an eligible inquiry against it, and link the opportunity. No company or deal is created automatically.

## Deploy when approved

1. Apply `supabase/migrations/202612100001_referral_partners.sql` to the intended Studio database and deploy Studio.
2. Set `STUDIO_INQUIRY_TOKEN` in Studio, a high-entropy secret of at least 32 characters. The Studio server reuses `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`. Keep the Supabase secret in Studio.
3. On the public marketing app set `STUDIO_INQUIRY_WEBHOOK_URL` to Studio’s HTTPS `/api/inquiries` endpoint, `STUDIO_INQUIRY_TOKEN` to the matching bearer, and `REFERRAL_ATTRIBUTION_SECRET` to a different high-entropy secret. The first active link sets a signed, HTTP-only, first-party cookie for up to 30 days. Studio checks the code again on submission.
4. Keep the existing inquiry webhook configured as fallback. If Studio delivery fails, the configured fallback receives the inquiry and the same reference for reconciliation. A fallback referral claim needs checking in Studio before it is used. With neither route able to deliver, the form reports an error and retains the entered details.
5. Confirm the draft terms and consent wording, test an authorized staging inquiry, and approve the production launch separately.

The inquiries route accepts a bearer-authenticated server request and returns a generic acknowledgement. The Studio inbox and financial records require a signed-in administrator or sales role. Approval and manual-payment recording require an administrator. Retain source claims and accounting records only for an approved period.

## Record and reconcile a payout

1. Match the inquiry to the new client and link the opportunity for their first eligible project. Review attribution and document eligibility using the agreed terms.
2. When the client accepts, move the linked opportunity to Won. From the bank or processor records, confirm that the payment cleared. Record only the eligible collected amount and its unique transaction reference. Attach the invoice and payment evidence in your bookkeeping records.
3. During reconciliation, record any credits or refunds. Check the calculated commission against the written terms and prior payouts. An administrator approves the outstanding amount.
4. Send the approved amount through your business bank. Once it completes, an administrator records the actual date, the bank confirmation reference, and a reconciliation note in Studio. The CRM keeps the history. The bank and bookkeeping records show that the transfer happened.

## Local integration

Start Studio in QA mode with `STUDIO_INQUIRY_TOKEN` and run `node scripts/demo.mjs --qa`. Run the marketing development server with the same bearer, a separate signing secret, and `STUDIO_INQUIRY_WEBHOOK_URL=http://127.0.0.1:3110/api/inquiries`. Use fictional QA company and partner data. Neither demo’s order or reservation interface sends customer information anywhere.
