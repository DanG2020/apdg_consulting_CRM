import { z } from "zod";
import { type ProviderStatus } from "./monitoring";
import { providerId, sameMonitorUrl } from "./better-stack";

const origin = "https://api.uptimerobot.com";
const stamp = z.iso.datetime({ offset:true });
const numericId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).transform(String);
const statusMap: Record<string,ProviderStatus> = {
  "0":"paused","1":"pending","2":"up","8":"validating","9":"down",
  PAUSED:"paused",STARTED:"pending",UP:"up",LOOKS_DOWN:"validating",DOWN:"down",
  MAINTENANCE:"maintenance",
};
const monitorSchema = z.object({
  id:numericId, url:z.string().nullable(), type:z.union([z.string(),z.number()]),
  status:z.union([z.string(),z.number()]).transform(value=>statusMap[String(value).toUpperCase()] ?? "pending"),
  interval:z.number().int().min(15).max(86400), keywordValue:z.string().nullish(),
  checkSSLErrors:z.boolean().optional(),
});
const incidentSchema = z.object({
  id: providerId, type:z.union([z.string(),z.number()]), monitor:z.object({id:numericId}),
  startedAt:stamp, resolvedAt:stamp.nullable(),
});
const statsSchema = z.object({time_series:z.array(z.object({timestamp:stamp,value:z.number()})).optional()});
export type RobotMonitor = z.infer<typeof monitorSchema>;
type RobotIncident = z.infer<typeof incidentSchema>;

export class RobotApiError extends Error {
  constructor(readonly status:number) { super(`UptimeRobot returned HTTP ${status}.`); }
}

export function uptimeRobot(token:string, request:typeof fetch = fetch) {
  async function get(path:string, query:Record<string,string> = {}) {
    const url = new URL("/v3"+path,origin);
    for (const [key,value] of Object.entries(query)) url.searchParams.set(key,value);
    const response = await request(url,{headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
    if (!response.ok) throw new RobotApiError(response.status);
    return response.json() as Promise<unknown>;
  }
  return {
    async monitor(id:string) {
      return monitorSchema.parse(await get("/monitors/"+providerId.parse(id)));
    },
    async monitors() {
      const page = z.object({data:z.array(monitorSchema),nextLink:z.string().nullable()}).parse(await get("/monitors",{limit:"200"}));
      if (page.nextLink) throw new Error("The UptimeRobot account exceeds the supported sync size.");
      return new Map(page.data.map(monitor=>[monitor.id,monitor]));
    },
    async incidents() {
      const schema = z.object({data:z.array(incidentSchema),nextLink:z.string().nullable()});
      const query = {limit:"200",type:"Downtime"};
      const first = schema.parse(await get("/incidents",query));
      const cursor = first.nextLink ? new URL(first.nextLink,origin).searchParams.get("cursor") : null;
      const next = cursor && /^[A-Za-z0-9_-]+$/.test(cursor) ? schema.parse(await get("/incidents",{...query,cursor})) : null;
      const groups = new Map<string,RobotIncident[]>();
      for (const incident of [...first.data,...(next?.data ?? [])]) {
        if (typeof incident.type === "string" && incident.type.toLowerCase() !== "downtime") continue;
        const list = groups.get(incident.monitor.id) ?? [];
        list.push(incident);
        groups.set(incident.monitor.id,list);
      }
      return {groups, truncated:Boolean(next ? next.nextLink : first.nextLink)};
    },
    async samples(id:string, observed:string) {
      const from = new Date(Date.parse(observed)-60*60*1000).toISOString();
      const stats = statsSchema.parse(await get("/monitors/"+providerId.parse(id)+"/stats/response-time",{from,to:observed,includeTimeSeries:"true"}));
      return stats.time_series?.map(item=>item.timestamp) ?? [];
    },
  };
}

export function matchRobotMonitor(monitor:RobotMonitor,id:string,site:{url:string;kind:string;expected_text:string}) {
  const type = String(monitor.type).toUpperCase();
  const kind = type === "HTTP" || type === "1" ? "http" : type === "KEYWORD" || type === "2" ? "content" : null;
  if (monitor.id !== id || !sameMonitorUrl(monitor.url,site.url) || !kind || kind !== site.kind
    || (kind === "content" && monitor.keywordValue !== site.expected_text)) {
    throw new Error("The provider monitor does not match the website URL or expected-text check.");
  }
}

export function robotObservation(monitor:RobotMonitor,samples:string[],incidents:RobotIncident[],observed:string) {
  const observedTime = Date.parse(observed);
  const events = incidents.filter(item=>item.monitor.id===monitor.id && Date.parse(item.startedAt)<=observedTime
    && (!item.resolvedAt || (Date.parse(item.resolvedAt)>=Date.parse(item.startedAt) && Date.parse(item.resolvedAt)<=observedTime)));
  // During an outage the provider may emit no response-time points. An incident
  // records a confirmed transition, while the sync clock only records API contact.
  const timestamps = [...samples,...events.flatMap(item=>item.resolvedAt?[item.startedAt,item.resolvedAt]:[item.startedAt])];
  const latest = timestamps.reduce((result,value)=> {
    const time = Date.parse(value);
    return time<=observedTime && time>result ? time : result;
  },0);
  return {
    p_provider:"uptime_robot",p_id:monitor.id,p_observed:observed,p_state:monitor.status,
    p_checked:latest ? new Date(latest).toISOString() : null,
    p_interval:monitor.interval,p_tls:Boolean(monitor.checkSSLErrors && monitor.url?.startsWith("https:")),p_tls_notice:null,
    p_incidents:events.map(item=>({id:item.id,started:item.startedAt,recovered:item.resolvedAt})),
  };
}
