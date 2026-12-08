import { isIP } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const providerOrigin = "https://incidents.betterstack.com";
export const providerId = z.string().regex(/^[0-9]{1,32}$/);
const timestamp = z.iso.datetime({ offset:true });
export function verifyBetterStackWebhook(authorization:string|null, secret:string) {
  if (secret.length < 32) return false;
  const expected = "Basic " + Buffer.from("apdg-studio:"+secret).toString("base64");
  const digest = (value:string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(authorization ?? ""),digest(expected));
}
const monitorSchema = z.object({
  id:providerId,
  attributes:z.object({
    url:z.string().nullable(), status:z.enum(["up","down","validating","paused","pending","maintenance"]),
    last_checked_at:timestamp.nullable(), check_frequency:z.number().int().min(15).max(86400),
    effective_check_frequency:z.number().int().min(15).max(86400).nullable().optional(),
    verify_ssl:z.boolean(), ssl_expiration:z.number().int().nullable().optional(),
    monitor_type:z.string(), pronounceable_name:z.string(), required_keyword:z.string().nullable().optional(),
  }),
});
const incidentSchema = z.object({
  id:providerId,
  attributes:z.object({
    status:z.enum(["Started","Acknowledged","Resolved","Validating","Unconfirmed"]),
    started_at:timestamp.nullable(), resolved_at:timestamp.nullable(),
  }),
  relationships:z.object({ monitor:z.object({ data:z.object({id:providerId}).nullable() }).optional() }).optional(),
});
type Monitor = z.infer<typeof monitorSchema>;
type Incident = z.infer<typeof incidentSchema>;

export function approvedMonitorUrl(value:string) {
  const url = new URL(value);
  const host = url.hostname.replace(/\.$/,"").toLowerCase();
  if (!["https:","http:"].includes(url.protocol) || !host.includes(".") || url.username || url.password
    || url.hash || url.port || isIP(host) || /\.(example|test|invalid|localhost|local|internal|onion|lan|home|intranet)$/.test(host)) {
    throw new Error("Use an authorized public HTTP or HTTPS hostname, without credentials or a custom port.");
  }
  return url.href;
}

export function sameMonitorUrl(actual:string|null, expected:string) {
  if (!actual) return false;
  try { return new URL(actual).href === new URL(expected).href; } catch { return false; }
}

export function betterStack(token:string, team:string|undefined, request:typeof fetch = fetch) {
  async function json(path:string, init?:RequestInit) {
    const url = new URL(path,providerOrigin);
    if (url.origin !== providerOrigin) throw new Error("Unexpected provider destination.");
    if (team) url.searchParams.set("team_id",team);
    const response = await request(url,{
      ...init, headers:{ Authorization:"Bearer "+token, "Content-Type":"application/json" },
      redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Better Stack returned HTTP ${response.status}.`);
    return response.json() as Promise<unknown>;
  }
  return {
    async enroll(site:{id:string;url:string;expected_text:string;tls_check:boolean}, escalation?:string) {
      const url = approvedMonitorUrl(site.url);
      const name = "APDG Studio " + site.id;
      const kind = site.expected_text ? "keyword" : "status";
      const existing = z.object({data:z.array(monitorSchema)}).parse(await json("/api/v4/monitors?pronounceable_name="+encodeURIComponent(name))).data;
      if (existing.length > 1) throw new Error("Multiple provider monitors match. Review them in Better Stack.");
      const monitor = existing[0] ?? monitorSchema.parse(z.object({data:z.unknown()}).parse(await json("/api/v4/monitors",{
        method:"POST",
        body:JSON.stringify({
          url, pronounceable_name:name, monitor_type:kind, http_method:"get", check_frequency:180,
          follow_redirects:false, verify_ssl:site.tls_check && url.startsWith("https:"),
          ...(site.expected_text ? {required_keyword:site.expected_text} : {}),
          ...(site.tls_check && url.startsWith("https:") ? {ssl_expiration:14} : {}),
          ...(escalation ? {escalation_policy_id:escalation} : {email:true}),
        }),
      })).data);
      if (!sameMonitorUrl(monitor.attributes.url,url) || monitor.attributes.monitor_type !== kind
        || (kind === "keyword" && monitor.attributes.required_keyword !== site.expected_text)) {
        throw new Error("The provider monitor does not match the saved endpoint or check type.");
      }
      return monitor;
    },
    async monitor(id:string):Promise<Monitor> {
      return z.object({data:monitorSchema}).parse(await json("/api/v4/monitors/"+providerId.parse(id))).data;
    },
    async incident(id:string):Promise<Incident> {
      const result = z.object({data:incidentSchema}).parse(await json("/api/v7/incidents/"+providerId.parse(id))).data;
      if (result.id !== id) throw new Error("The provider incident ID did not match.");
      return result;
    },
    async incidents(monitorId:string):Promise<Incident[]> {
      return z.object({data:z.array(incidentSchema).max(50)}).parse(await json("/api/v7/incidents?per_page=50&monitor_id="+providerId.parse(monitorId))).data;
    },
  };
}

export function canonicalObservation(monitor:Monitor, incidentList:Incident[], expectedId:string, expectedUrl:string, observed:string) {
  if (monitor.id !== expectedId || !sameMonitorUrl(monitor.attributes.url,expectedUrl)) throw new Error("The provider monitor no longer matches this site.");
  const item = monitor.attributes;
  return {
    p_id:monitor.id,p_observed:observed,p_state:item.status,p_checked:item.last_checked_at,
    p_interval:item.effective_check_frequency ?? item.check_frequency,p_tls:item.verify_ssl,p_tls_notice:item.ssl_expiration ?? null,
    p_incidents:incidentList.flatMap(incident => {
      const { attributes } = incident;
      if (incident.relationships?.monitor?.data?.id !== monitor.id || !attributes.started_at || attributes.status === "Unconfirmed") return [];
      return [{id:incident.id,started:attributes.started_at,recovered:attributes.status === "Resolved" ? attributes.resolved_at : null}];
    }),
  };
}
