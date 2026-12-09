# APDG Studio

Private CRM and delivery workspace for APDG Consulting. This directory is an independent Next.js application with its own install, deployment, environment, and database. The public marketing website has no dependency on Studio.

## Local preview

Use Node 20.19 or newer. In this folder run:

```sh
npm ci
npm run demo
```

Open [Studio](http://127.0.0.1:3100/login), choose a teammate, and select **Continue to Studio**. The loopback server starts from an empty PGlite workspace in `.studio/workspace` and seeds only teammate identities. Your work persists across restarts. Local sign-in is for evaluation. It is disabled in production builds and when managed credentials are configured.

Use **Sales → Import Leads** and the [blank template](public/lead-import-template.csv). Studio previews CSV files and the Prospects sheet in XLSX files. Review the reported research date and mappings before importing. Existing matches are skipped. On a hosted project, apply both prospect research migrations before using the importer. Uploaded companies appear in Prospects, where you can verify the research and choose when to create an opportunity. Keep real research files and the local database out of Git. The old mixed local sample workspace remains intact in `.studio/postgres`. Open it separately with `npm run samples` at port 3102 if you need to review or recover earlier records. Do not copy that database into the managed workspace. Re-enter or import only records your team recognizes as genuine. Automated QA uses its own database in `.studio/qa`.

## Private team setup

1. Create a dedicated Supabase project. Disable public signup in Auth. From the Auth user dashboard, use administrator-created accounts with unique email addresses and strong temporary passwords, shared through your password manager. Configure confirmed email according to your team policy. Each teammate signs in with the issued credentials and changes the password in Studio Settings. Provision or reset accounts through the Auth administrator.
2. Link the Supabase CLI to that project from this folder and run `supabase db push`. For a local Supabase stack, use `supabase start` and `supabase db reset --local`. The PGlite fixture scripts are outside `supabase/migrations`.
3. Give each invited Auth user an active membership through the trusted Supabase SQL editor. Use their real UUID in place of the placeholder. Adjust or deactivate membership there when access changes.

   ```sql
   insert into public.studio_members(user_id, display_name, role)
   values ('<auth-user-uuid>', 'Adam Papoushek', 'sales');
   ```

4. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the dedicated project. Keep `STUDIO_LOCAL_DEMO` unset or `0`. CRM sign-in uses the member’s session and database permissions. The optional monitor sync has separate server-only credentials.
5. Run `npm run dev` and verify signed-out access, each team role, password rotation, revoked membership, and a staging CRM workflow before entering real client data. Managed Auth and Supabase deployment require your own project credentials. See [Production readiness](docs/production-readiness.md) and [UptimeRobot pilot](docs/phase-2-monitoring.md).

## Deployment

Import this directory as its own Vercel project or build it on a Node host with `npm ci && npm run build`. Use the same two Supabase environment variables in the deployment. Assign Studio its own hostname, configure that origin in Supabase Auth, and keep preview deployments on a separate test database. Check authenticated responses remain private and uncached. Enable provider backups, establish retention and verified deletion procedures, and limit membership to assigned staff.

### Roles

Active members share CRM data. Administrators and sales can manage sales records and conversion. Engineers manage delivery records, work logs, and tasks. Viewers have read-only access. Saved profiles are private to their creator. Membership is administered through Supabase. Contact sourcing, consent evidence and opt-outs are recorded manually. Use the [CRTC’s CASL guidance](https://crtc.gc.ca/eng/com500/faq500.htm) and the [Privacy Commissioner’s business guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda_brief/) to establish your outreach and retention process before importing client information.

## Structure and checks

- `app/` contains the authentication flow, protected routes and server actions.
- `components/` contains the dashboard, CRM and delivery workflows.
- `lib/` contains validation, score and filter rules, and the production and local database adapters.
- `supabase/migrations/` contains the CRM schema, access policies, audit triggers, workflow transactions, and monitoring-ready tables.
- `docs/` contains the monitoring decision and the APDG Site Health Standard.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

`npm test` runs migrations on embedded PostgreSQL with Supabase role and UID stubs, verifies the relational workflow and database authorization, and runs UptimeRobot and Better Stack API fixture tests. It is separate from hosted Supabase and live provider acceptance.

Studio uses a single-team snapshot query and a 250-row prospect import limit with a database-enforced three-batch-per-minute window. Review real data volume before switching list views to query-level pagination. The pipeline uses an accessible stage form on each deal. Support terms are stored per agreement and catalog terms can be updated in trusted SQL. The UptimeRobot Free pilot syncs authorized external checks and incidents on the configured schedule.
