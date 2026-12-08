import { providerId, verifyBetterStackWebhook } from "../../../../lib/better-stack";
import { monitoringBackend, pilotConfigured } from "../../../../lib/provider-server";

export const runtime = "nodejs";

async function incidentId(request:Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks:Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 8192) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const id = providerId.safeParse(data?.incident);
    return id.success ? id.data : null;
  } catch { return null; }
}

export async function POST(request:Request) {
  const secret = process.env.BETTER_STACK_WEBHOOK_PASSWORD;
  if (!pilotConfigured("better_stack") || !secret || secret.length < 32) return new Response(null,{status:503});
  if (!verifyBetterStackWebhook(request.headers.get("authorization"),secret)) return new Response(null,{status:401});
  const id = await incidentId(request);
  if (!id) return new Response(null,{status:400});

  const observed = new Date().toISOString();
  try {
    const backend = monitoringBackend();
    const incident = await backend.api.incident(id);
    const monitorId = incident.relationships?.monitor?.data?.id;
    if (!monitorId) return new Response(null,{status:204});
    const url = await backend.linkedSite(monitorId);
    if (url) await backend.observe(monitorId,url,observed,incident);
    return new Response(null,{status:204});
  } catch {
    return new Response(null,{status:502});
  }
}
