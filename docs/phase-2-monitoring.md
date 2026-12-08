# APDG Studio monitoring pilot

Use **UptimeRobot Free** for the first 5–10 websites. The monitoring subscription is $0 and calls can run from infrastructure Studio already uses. UptimeRobot performs the external checks and sends alerts. Studio reads the provider's data with a read-only key on a schedule.

| Provider | Cost and limits | Studio integration |
| --- | --- | --- |
| UptimeRobot Free | $0, 50 monitors, 5-minute website and keyword checks. Internal commercial and client work are permitted. The terms restrict standalone resale and rebranding. | The v3 API supports read-only keys and 10 requests per minute on Free. It documents private monitor, response-time, and incident reads. Email, app push and select chat integrations are free. Generic webhooks start on Team. The live Free-account contract and notification drill still need acceptance. |
| HetrixTools Free | $0, 15 monitors, 1-minute checks, four of 12 locations. Free accounts require a login every 90 days. Its terms allow organizational use and authorized API access, with restrictions on reuse of provider material and multiple free accounts. | Token-authenticated webhooks, email and API access are available on Free. v3 rate limits are per endpoint. Legacy v1/v2 calls have plan-specific monthly limits. A future adapter should confirm which provider field can establish an actual check timestamp. |
| Uptime Kuma | MIT-licensed, commercial use permitted. $0 incremental on an existing always-on host with spare capacity. No vendor monitor cap. | Documented authenticated Prometheus metrics expose status and response time. Native webhooks and notification providers deliver transitions. The internal Socket.IO API is unstable for third-party integration, and the scrape time alone does not establish the time the site was checked. |

Sources [UptimeRobot Free](https://uptimerobot.com/free-uptime-monitoring/) · [Terms](https://uptimerobot.com/terms/) · [Fair Use](https://uptimerobot.com/terms-fair-use/) · [API v3](https://uptimerobot.com/api/v3/) · [OpenAPI contract](https://github.com/uptimerobot/uptimerobot-cli/blob/main/openapi/openapi.yaml) · [HetrixTools pricing](https://hetrixtools.com/pricing/uptime-monitor/) · [Terms](https://hetrixtools.com/terms-of-service/) · [API limits](https://docs.hetrixtools.com/understanding-our-apis/) · [Webhook token](https://docs.hetrixtools.com/webhook-authentication-token/) · [Kuma license](https://github.com/louislam/uptime-kuma/blob/master/LICENSE) · [Prometheus](https://github.com/louislam/uptime-kuma/wiki/Prometheus-Integration) · [Webhooks](https://github.com/louislam/uptime-kuma/blob/master/server/notification-providers/webhook.js) · [Internal API](https://github.com/louislam/uptime-kuma/wiki/Internal-API/6f150dae98532c8b4e2228990505e45cbd5d34e8)

## Rollout and cost around 100 sites

- Keep the default UptimeRobot sync batch at six. An ordinary run takes one monitor-list request, one incident-list request and up to six timestamp reads. An additional incident-history page costs one more request. One run per minute normally refreshes ten sites in two runs. This is separate from the provider's five-minute check interval and confirmation retries. Avoid bulk linking during a sync if the provider returns 429. The next scheduled sync will retry.
- At 50 monitored endpoints, the Free plan runs out of slots. Around 100, UptimeRobot Team lists $46 monthly or $39/month billed annually for 100 monitors. The same adapter can use a larger sync batch, up to 30 sites per minute, once the larger API quota has been verified. Budget slots per endpoint, including keyword or separate endpoint checks.
- If monthly cash cost matters more than managed hosting, budget a DigitalOcean 1 GB Droplet at US$6/month plus US$1.80 for daily backups, totaling **US$7.80/month** before taxes. A 2 GB Droplet plus daily backups is **US$15.60/month**. Both include transfer and storage within the published allowances. Reuse an existing domain and notification channel, use automated TLS, and budget roughly 30–60 minutes per month for patching, backups and alert tests, plus incident time. At an internal rate of US$50/hour that is US$32.80–57.80 per month for 1 GB, or US$40.60–65.60 for 2 GB with routine labor. Test capacity and retention around 100 sites. A second location or independent watchdog adds cost if you need it. Kuma remains a fallback with its own adapter work.

Sources [UptimeRobot plans](https://uptimerobot.com/pricing/) · [DigitalOcean compute](https://www.digitalocean.com/pricing/droplets) · [DigitalOcean backups](https://www.digitalocean.com/pricing/backups)

## Configure a staging pilot after approval

1. Apply the Studio migrations to the dedicated managed Supabase project. Configure its public project variables for the usual sign-in flow. Set `SUPABASE_SECRET_KEY` server-side so the scheduler can write verified observations through service-only database functions.
2. Create one APDG-owned UptimeRobot Free account. Generate a read-only key in Integrations & API and set `UPTIMEROBOT_API_KEY` in Studio's server environment. Keep these values in the host's secret store and share through the team password manager.
3. Use an approved public HTTPS test endpoint with a stable healthy response and a reversible failure switch. Enable email or an existing team Discord or Google Chat integration for down and recovery events in UptimeRobot. Keep the provider project and its status pages private to the team where applicable.
4. Generate a random `MONITORING_SYNC_SECRET` of at least 32 characters. Store it in Studio and the scheduler. Configure **one** existing scheduler to POST to the approved Studio origin plus `/api/monitoring/uptime-robot/sync` every minute with header `Authorization: Bearer <MONITORING_SYNC_SECRET>`. Standard cron on an existing always-on machine or Supabase Cron with `pg_net` and Vault can send this request. The scheduler only triggers synchronization. The Free plan does not require an incoming provider webhook. Vercel Hobby is restricted to personal use and its built-in cron has a daily minimum interval.
5. Create the HTTP or keyword monitor in UptimeRobot. From its Studio site record, link the numeric monitor ID as an administrator or engineer and confirm monitoring authorization. Studio verifies the URL and the check type and keyword through UptimeRobot before storing the link. Switching providers preserves incident history. Pause any superseded monitor in its provider dashboard after the replacement is verified if its alerts are redundant.
6. Record a successful sync response. UptimeRobot's native alerts continue if Studio is unavailable. The response reports processed monitors, individual failures and whether history was truncated. Studio processes up to 400 recent downtime incidents from the account per sync and keeps imported history in its database. If the history is truncated, use the provider dashboard to investigate older events. At higher event volume implement deeper reconciliation before relying on Studio as the only incident record.

Sources [Supabase Cron](https://supabase.com/docs/guides/cron) · [Supabase scheduled HTTP with Vault](https://supabase.com/docs/guides/functions/schedule-functions) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)

## Live acceptance record

Run against one controlled test endpoint. Keep the status changes isolated from production client traffic.

| Step | Record |
| --- | --- |
| Return the expected HTTP response | UptimeRobot monitor ID, real check/sample timestamp and Studio Available status |
| Make the test endpoint return 503 | Change time, provider incident ID and detection time, Studio incident and team alert delivery |
| Restore the successful response | Change time, provider recovery and notification delivery, same incident updated in Studio |
| Pause the sync job briefly, then resume | Studio shows stale provider data and catches up after sync, without duplicate incidents |

The provider's timestamp and Studio's sync time have distinct labels. During an outage, response-time samples may stop. Studio keeps the last provider-recorded sample or incident timestamp and uses a fresh provider status to display the continuing outage. Missing evidence, stale results, provider errors and paused checks have separate states.

Baseline coverage is HTTP availability or an agreed keyword. Explicit certificate and domain expiry monitoring, browser journeys, API assertions, and backend dependency checks are outside the Free pilot. Keep the paid Better Stack integration as a legacy, opt-in adapter.
