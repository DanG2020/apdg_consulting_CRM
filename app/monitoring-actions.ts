"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "../lib/access";
import { approvedMonitorUrl, providerId } from "../lib/better-stack";
import { activeMonitorProvider, monitoringBackend, pilotConfigured } from "../lib/provider-server";
import { robotBackend } from "../lib/robot-server";

export async function linkUptimeRobot(form:FormData) {
  const {member,store,demo} = await requireSession();
  const result = z.object({site:z.uuid(),monitor:providerId,authorized:z.literal("on")}).safeParse(Object.fromEntries(form));
  if (!result.success) redirect("/sites?error=Enter+the+monitor+ID+and+confirm+authorization.");
  const {site:id,monitor} = result.data;
  const path = "/sites/"+id;
  const fail = (message:string) => redirect(path+"?error="+encodeURIComponent(message));
  if (member.role !== "admin" && member.role !== "engineer") fail("Your role cannot link monitors.");
  if (demo || !pilotConfigured("uptime_robot")) fail("Connect the managed database and UptimeRobot before linking a monitor.");
  const site = (await store.snapshot()).sites.find(item=>item.id===id);
  if (!site) redirect("/sites?error=Website+not+found.");
  let error = "";
  try {
    const claim = await store.rpc("studio_begin_robot_link",{p_site:id});
    if (claim === "busy") {
      error = "A link request was just made for this site. Wait a minute and retry.";
    } else {
      await robotBackend().link(site,monitor);
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    error = message.startsWith("Use an authorized public") ? message
      : "Could not link this monitor. Confirm the ID, API key, website URL and check type match UptimeRobot.";
  }
  if (error) fail(error);
  revalidatePath("/","layout");
  redirect(path+"?saved=UptimeRobot+monitor+linked.+Waiting+for+the+scheduled+sync.");
}

export async function configureMonitor(form:FormData) {
  const {member,store,demo} = await requireSession();
  const result = z.object({site:z.uuid(),operation:z.enum(["enroll","refresh"])}).safeParse(Object.fromEntries(form));
  if (!result.success) redirect("/sites?error=Choose+a+registered+site.");
  const {site:id,operation} = result.data;
  const path = "/sites/"+id;
  const fail = (message:string) => redirect(path+"?error="+encodeURIComponent(message));
  if (member.role !== "admin" && member.role !== "engineer") fail("Your role cannot configure or sync monitors.");
  if (demo || activeMonitorProvider() !== "better_stack" || !pilotConfigured("better_stack")) fail("Connect the managed database and Better Stack before enabling monitoring.");
  if (operation === "enroll" && form.get("authorized") !== "on") fail("Confirm authorization before enabling the external check.");
  const site = (await store.snapshot()).sites.find(item => item.id === id);
  if (!site) redirect("/sites?error=Website+not+found.");
  const backend = monitoringBackend();
  let error = "";
  const observed = new Date().toISOString();
  try {
    approvedMonitorUrl(site.url);
    const result = await store.rpc("studio_begin_monitor",{p_site:id,p_enroll:operation === "enroll"});
    if (result === "busy") {
      error = "A request was just made for this site. Wait a minute and retry.";
    } else if (operation === "enroll") {
      const monitor = await backend.api.enroll(site,process.env.BETTER_STACK_ESCALATION_POLICY_ID);
      await backend.bind(site,monitor.id);
      await backend.observe(monitor.id,site.url,observed);
    } else {
      const check = (await store.health()).checks.find(check => check.site_id === id && check.provider === "better_stack" && check.enabled);
      if (!check) throw new Error("Site is not enrolled.");
      await backend.observe(check.external_id,site.url,observed);
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    error = message.startsWith("Use an authorized public") ? message
      : "Better Stack could not complete this request. Check the token, team, monitor settings and provider limits, then retry.";
    try { await backend.storeError(id,error); } catch { /* Keep the user-facing error if the database is unavailable. */ }
  }
  revalidatePath("/", "layout");
  if (error) fail(error);
  redirect(path+"?saved="+encodeURIComponent(operation === "enroll" ? "Better Stack enrollment linked." : "Provider data refreshed."));
}

export async function updateIncident(form:FormData) {
  const {store,member} = await requireSession();
  const result = z.object({ incident:z.uuid(), operation:z.enum(["save","acknowledge","resolve"]),
    notes:z.string().trim().max(6000),resolution:z.string().trim().max(6000) }).safeParse(Object.fromEntries(form));
  if (!result.success) redirect("/incidents?error=Check+the+incident+details.");
  if (member.role !== "admin" && member.role !== "engineer") redirect("/incidents?error=Your+role+cannot+edit+incidents.");
  try {
    const item = result.data;
    await store.rpc("studio_update_incident",{p_incident:item.incident,p_operation:item.operation,p_notes:item.notes,p_resolution:item.resolution});
  } catch {
    redirect("/incidents?error=Studio+could+not+save+this+update.+Closing+requires+provider+recovery+and+resolution+notes.");
  }
  revalidatePath("/", "layout");
  redirect("/incidents?saved=Incident+updated.");
}
