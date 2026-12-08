import "server-only";
import { createClient } from "@supabase/supabase-js";
import { betterStack, canonicalObservation } from "./better-stack";
import { managedConfig } from "./config";
import type { MonitoringProvider } from "./monitoring";

export function activeMonitorProvider() {
  return process.env.MONITORING_PROVIDER === "better_stack" ? "better_stack" : "uptime_robot";
}

export function pilotConfigured(provider:MonitoringProvider = activeMonitorProvider()) {
  const token = provider === "uptime_robot" && (process.env.MONITORING_SYNC_SECRET?.length ?? 0)>=32 ? process.env.UPTIMEROBOT_API_KEY
    : provider === "better_stack" ? process.env.BETTER_STACK_API_TOKEN : undefined;
  return Boolean(provider === activeMonitorProvider() && managedConfig() && token
    && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY));
}

export function serviceRpc() {
  const url = managedConfig()?.url;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Managed monitoring storage is not configured.");
  const client = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  return async (name:string, args:Record<string,unknown>) => {
    const {data,error} = await client.rpc(name,args);
    if (error) throw error;
    return data as unknown;
  };
}

export function monitoringBackend() {
  const token = process.env.BETTER_STACK_API_TOKEN;
  if (!token || !pilotConfigured("better_stack")) throw new Error("Monitoring provider setup required.");
  const api = betterStack(token,process.env.BETTER_STACK_TEAM_ID);
  const call = serviceRpc();
  return {
    api,
    async linkedSite(monitorId:string) {
      return await call("studio_provider_site",{p_id:monitorId}) as string|null;
    },
    async bind(site:{id:string;url:string;expected_text:string;tls_check:boolean}, monitorId:string) {
      await call("studio_bind_monitor",{p_site:site.id,p_id:monitorId,p_kind:site.expected_text?"content":"http",p_url:site.url});
    },
    async storeError(siteId:string,message:string) {
      await call("studio_monitor_error",{p_site:siteId,p_error:message});
    },
    async observe(monitorId:string,url:string,observed:string,incident?:Awaited<ReturnType<typeof api.incident>>) {
      const [monitor,incidents] = await Promise.all([api.monitor(monitorId),incident ? Promise.resolve([incident]) : api.incidents(monitorId)]);
      return call("studio_observe_monitor",canonicalObservation(monitor,incidents,monitorId,url,observed));
    },
  };
}
