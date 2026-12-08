export type MonitoringProvider = "uptime_robot" | "better_stack" | "uptime_kuma";

export const providerNames:Record<MonitoringProvider,string> = {
  uptime_robot:"UptimeRobot",better_stack:"Better Stack",uptime_kuma:"Uptime Kuma",
};

export type MonitorEnrollment = {
  siteId: string;
  kind: "http" | "content" | "tls" | "readiness" | "heartbeat" | "staging_flow";
  url: string;
  expectedText?: string;
};
export type MonitorEvent = {
  externalMonitorId: string;
  externalIncidentId: string;
  state: "opened" | "recovered";
  occurredAt: string;
};

export type ProviderStatus = "up" | "down" | "validating" | "paused" | "pending" | "maintenance";
export type MonitorCheck = {
  id:string; site_id:string; provider:MonitoringProvider; external_id:string; enabled:boolean; kind:string;
  provider_status:ProviderStatus; last_checked_at:string|null; observed_at:string|null; interval_seconds:number;
  tls_verified:boolean; tls_expiry_notice_days:number|null;
};
export type MonitorIncident = {
  id:string; check_id:string; provider_incident_id:string; severity:string;
  status:"open"|"investigating"|"resolved"; opened_at:string; recovered_at:string|null;
  acknowledged_at:string|null; investigation_notes:string; resolution_notes:string; closed_at:string|null;
};
export type HealthData = { checks:MonitorCheck[]; incidents:MonitorIncident[] };

export function siteHealth(check: MonitorCheck | undefined, error: string, now: number, configured: boolean) {
  if (!check) return { label:error ? "Setup required" : "Not monitored", tone:error ? "amber" : "neutral" };
  if (!configured) return { label:"Setup required",tone:"amber" };
  if (error) return { label:"Sync error",tone:"amber" };
  if (check.provider_status === "paused") return { label:"Paused",tone:"neutral" };
  if (check.provider_status === "maintenance") return { label:"Maintenance",tone:"neutral" };
  if (check.provider === "uptime_robot" && check.observed_at
    && now-Date.parse(check.observed_at)>Math.max(420,2*check.interval_seconds)*1000) return { label:"Stale",tone:"amber" };
  // UptimeRobot's last outage transition can be older than the latest
  // successful provider sync. Keep a confirmed current outage visible.
  if (check.provider === "uptime_robot" && check.observed_at && check.provider_status === "down") return { label:"Down",tone:"rose" };
  if (check.provider === "uptime_robot" && check.observed_at && check.provider_status === "validating") return { label:"Checking possible outage",tone:"amber" };
  if (!check.last_checked_at) return { label:"Waiting for first check",tone:"neutral" };
  if (now - Date.parse(check.last_checked_at) > Math.max(180,check.interval_seconds * 3)*1000) return { label:"Stale",tone:"amber" };
  if (check.provider_status === "down") return { label:"Down",tone:"rose" };
  if (check.provider_status === "up") return { label:"Available",tone:"green" };
  if (check.provider_status === "validating") return { label:"Verifying recovery",tone:"amber" };
  return { label:"Pending",tone:"neutral" };
}

/** Future integrations authenticate and normalize before the Studio incident layer ingests an event. */
export interface MonitoringAdapter {
  provider: MonitoringProvider;
  enroll(check: MonitorEnrollment): Promise<{ externalMonitorId: string }>;
  pause(externalMonitorId: string): Promise<void>;
  authenticateAndReadEvent(request: Request): Promise<MonitorEvent | null>;
}

export interface ResearchAdapter {
  propose(company: { name: string; sourceUrls: string[] }): Promise<{
    summary: string;
    sources: string[];
    questions: string[];
    uncertainties: string[];
  }>;
}
