# APDG Site Health Standard

## Website specification

Record the URL, expected status and stable public content, domain and hosting owners, handoff contacts, hosting reference, critical functions, and approved external checks. Keep credentials in the customer’s agreed vault. At a minimum, arrange HTTPS availability monitoring, certificate expiry checks, escalation ownership, error logging where appropriate, and a documented last-known-good deployment and rollback path.

## Application specification

Expose a cheap liveness endpoint where applicable. Add a separately protected readiness check for relevant dependencies, with explicit timeouts and generic external responses. Use an authenticated endpoint or private connection for health checks that touch internal systems. Add job heartbeats for scheduled workloads and structured failure logs for integrations. Give dedicated monitor identities least privilege. Avoid including configuration, environment values, dependency names or client data in public responses.

### Next.js liveness example

For a customer application where a public probe is appropriate, put this in `app/api/health/route.ts`.

```ts
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
```

Use a short, read-only operation such as `SELECT 1` with a deadline for a private database readiness endpoint. Return a generic 503 when unavailable. Log the diagnostic reason internally. This liveness example only establishes that the application can answer a request.

## Deployment checklist

- [ ] Confirm customer ownership, production origin, DNS and valid TLS.
- [ ] Review environment variables, credentials, account roles and backup coverage.
- [ ] Confirm representative pages, accessibility, expected status/redirects, and agreed integrations.
- [ ] Verify logging, safe error messages, the deployment owner and rollback instructions.
- [ ] Record the previous working version and rehearse the rollback on a safe environment.
- [ ] Record support coverage, initial response target, escalation contacts and contracted exclusions.

## Monitoring enrollment checklist

- [ ] Obtain permission for the intended hostname, requests and expected response.
- [ ] Register the site and approved checks in Studio; add the provider’s monitor reference.
- [ ] Configure low-impact HTTPS and content checks, certificate expiry and escalation recipients.
- [ ] Configure protected readiness, heartbeat or sandbox business checks where agreed.
- [ ] Trigger and recover a test incident using a safe test endpoint. Confirm deduplication and owner assignment before enabling production alert routing.
- [ ] Review alerts after the first week. Tune intervals and confirmation thresholds to reflect actual service scope.

## Incident response template

| Field | Record |
| --- | --- |
| Identification | Incident ID, client, site, check, provider alert reference, detected time and reporting source |
| Impact | Customer-visible effect, severity, affected features, scope and contract coverage |
| Ownership | Incident owner, escalation contact, first response and next update time |
| Investigation | Observed symptoms, last deployment, relevant redacted logs, attempted checks and results |
| Mitigation | Agreed fix, rollback, deployment or third-party escalation |
| Communication | What the client was told, when, and what the next update will cover |
| Recovery | Independent verification, recovery time, owner signoff |
| Follow-up | Cause, preventive action, assigned owner and due date |
