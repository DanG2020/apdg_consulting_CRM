# APDG Studio production readiness

**Release verdict: staging candidate.** The relational workflows work with persistent PostgreSQL data locally. Hosted authentication, managed backup and recovery, and the authorized live UptimeRobot pilot require operator configuration and acceptance testing.

| Feature | Status | Evidence and remaining work |
| --- | --- | --- |
| Authentication and membership | Partial | Verified private route gating and local user selection. Supabase password sign-in with verified claims and active membership is implemented. Hosted account provisioning, rotation and sign-out need staging verification. |
| Companies and contacts | Working locally | Postgres company edits, source links and multiple contacts per company. |
| Prospects and deal pipeline | Working locally | Lead plus deal creation, stage edits, archived audit history, lost reason, next actions, board and table. |
| CSV and duplicate handling | Working locally | Downloadable blank template, column mapping, row validation, domain and name/city matching, explicit skip or single-match research merge. DB batch enforces role and rate limits. |
| Research provenance | Working locally | Dates, source links, reviewer-selected verification, and separate unverified AI findings. Import does not promote AI findings to evidence. |
| Tasks and reminders | Partial | Assigned due-date tasks and in-app queues work. External reminder delivery is absent. |
| Client conversion and projects | Working locally | Won-only, repeat-safe conversion preserves company/contact/deal links; project records and milestones persist. |
| Sites and support plans | Working locally | Website inventory and per-client plan assignment. Plans are informational agreements; invoices and billing are absent. |
| Provider enrollment and incidents | Partial | Read-only UptimeRobot v3 API reconciliation, service-only ingestion, stale status, acknowledgement and recovery workflow. Provider fixtures and embedded Postgres tests passed. Live detection and delivery are pending. |
| Old sample and QA rows | Isolated | The existing local database was kept in `.studio/postgres`. The main local workspace and independent QA database use different paths and separate cookies. Managed migrations create no companies, leads or demo users. |
| Access and audit | Working in embedded tests | SQL rejects anonymous/nonmember reads, blocks unauthorized writes, records stage and incident changes, and allows revocation without waiting for a session expiry. Check equivalent Auth/PostgREST behavior on staging. |
| Backups and restoration | Missing operational verification | No hosted project or approved retention/restore test is configured. Complete the release steps below. |

Cedar & Finch Studio, Junction Supply Works and Lakeshore Fixture Co. were seeds. Owner QA Studio, Owner QA Import and QA Studio Cedar Tests came from earlier browser tests. Their records and placeholder domains remain only in the preserved legacy local database. Any earlier user-entered rows were left there as well.

## Local test evidence

- Playwright used synthetic records on port 3110 only. CSV mapping, per-row errors, normalized duplicate handling, reviewed merges, company edits, two contacts, a stage update, call, follow-up, won conversion, support plan assignment, project creation and site registration passed.
- Restarted the QA server on port 3110 and verified the same records through the UI. Checked the normal local workspace independently and found it empty. The earlier unconfigured Better Stack webhook returned 503.
- The independent browser review verified the four navigation sections, keyboard navigation, and 320 px reflow at 200% text size. The prospects table scrolls within its labelled region.
- Lint, typecheck, automated SQL/provider tests and the production build passed. Provider fixtures do not prove live provider delivery.

## Before real prospect data

1. Provision a dedicated Supabase project. Disable public signup, set email/password policies, use named accounts, and grant only the required Studio roles. Seed only team memberships in that project.
2. Apply the SQL migrations to staging. The normalization migration may reject a database that already has equivalent website domains. Review and reconcile conflicts in a backup copy without deleting source data. Keep migration output and use the staging snapshot as the pre-release restore point.
3. Verify administrator, sales, engineering, and read-only permissions with actual accounts and PostgREST. Revoke a test membership and confirm all protected operations close. Validate login/logout, password rotation, application secrets, provider secrets and request limits.
4. Establish private workspace access, service ownership and a retention process. Import only necessary business contact fields and source evidence. Apply your consent and opt-out rules independently of CRM availability. Keep production records out of screenshots, logs, CSV fixture files and QA databases.
5. Enable daily backups on the chosen managed plan or an approved encrypted export process. Define the acceptable data-loss window and restore time with the team. Restore into separate staging and compare company/deal counts, foreign keys, recent audit events and member access before calling recovery verified.
6. Deploy only after approval. Configure the initial provider check on an opted-in, controlled hostname. Follow the [pilot workflow](phase-2-monitoring.md) and collect the failure, staff notification and recovery evidence before enrolling client sites.

The app uses one shared workspace with a team-wide snapshot and a bounded recent audit view. Add query-level pagination, dedicated history reads and deletion/retention tooling as record count and support obligations grow. Supabase public configuration is separate from provider and ingestion credentials.
