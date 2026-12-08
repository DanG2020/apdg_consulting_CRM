import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { matchRobotMonitor, RobotApiError, robotObservation, uptimeRobot } from "./uptime-robot";
import { pilotConfigured, serviceRpc } from "./provider-server";
import { approvedMonitorUrl } from "./better-stack";

type Target = {site_id:string;external_id:string;url:string;kind:string;expected_text:string};

export function syncAuthorized(authorization:string|null, secret:string) {
  const hash = (value:string) => createHash("sha256").update(value).digest();
  return secret.length>=32 && timingSafeEqual(hash(authorization ?? ""),hash("Bearer "+secret));
}

export function robotBackend() {
  const token = process.env.UPTIMEROBOT_API_KEY;
  if (!pilotConfigured("uptime_robot") || !token) throw new Error("UptimeRobot setup required.");
  const api = uptimeRobot(token);
  const call = serviceRpc();
  return {
    async link(site:{id:string;url:string;expected_text:string},id:string) {
      approvedMonitorUrl(site.url);
      const kind = site.expected_text ? "content" : "http";
      matchRobotMonitor(await api.monitor(id),id,{...site,kind});
      await call("studio_bind_robot",{p_site:site.id,p_id:id,p_kind:kind,p_url:site.url});
    },
    async sync() {
      const batchSize = Number(process.env.UPTIMEROBOT_SYNC_BATCH_SIZE ?? "6");
      if (!Number.isInteger(batchSize) || batchSize<1 || batchSize>30) throw new Error("Invalid monitoring sync batch size.");
      const targets = await call("studio_claim_robot_sync",{p_limit:batchSize}) as Target[];
      if (!targets.length) return {checked:0,failed:0,historyTruncated:false};
      const observed = new Date().toISOString();
      const [monitors,incidents] = await Promise.all([api.monitors(),api.incidents()]);
      const results = await Promise.allSettled(targets.map(async target => {
        const {external_id:id,site_id:siteId} = target;
        try {
          const monitor = monitors.get(id);
          if (!monitor) throw new Error("The linked monitor was not found in the UptimeRobot account.");
          matchRobotMonitor(monitor,id,target);
          const samples = monitor.status === "paused" || monitor.status === "pending" ? [] : await api.samples(id,observed);
          return await call("studio_observe_provider_monitor",robotObservation(monitor,samples,incidents.groups.get(id) ?? [],observed));
        } catch (cause) {
          const detail = cause instanceof RobotApiError && cause.status === 429
            ? "UptimeRobot rate limit reached. Studio will retry on a scheduled sync."
            : "Studio could not verify this monitor. Check its UptimeRobot settings and API access.";
          await call("studio_monitor_error",{p_site:siteId,p_error:detail});
          throw cause;
        }
      }));
      return {checked:results.filter(result=>result.status==="fulfilled" && result.value===true).length,
        failed:results.filter(result=>result.status==="rejected").length,historyTruncated:incidents.truncated};
    },
  };
}
