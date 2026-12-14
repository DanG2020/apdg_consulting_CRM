"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentSession, demoCookie, requireSession } from "../lib/access";
import { demoEnabled } from "../lib/config";
import { findDemoTeammate } from "../lib/demo-teammates";
import { supabase } from "../lib/supabase";
import { canSell, canWrite, criteriaKeys, nextReadyProspect, projectStages, readyToCallQueue, stages, today, verificationQueue } from "../lib/model";
import { importPreview, maxCsvBytes, maxImportRows } from "../lib/import";
import { cents, coordinates, dbMessage, id, optionalDate, optionalId, required, text, url } from "../lib/validation";

import { referralOperation } from "../lib/referrals";

const routes = ["inbox","referrals","overview","companies","leads","ready-to-call","deals","tasks","clients","projects","sites","settings"];
function safePath(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\/[a-z-]+(?:\/[0-9a-f-]{36})?$/.test(value)) return "/overview";
  return routes.includes(value.split("/")[1]) ? value : "/overview";
}
const notify = (path: string, kind: "saved" | "error", message: string) => `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`;

const verificationStatus = z.enum(["unverified","partial","verified"]);
function verificationFields(verification: z.infer<typeof verificationStatus>, sources: string) {
  const source_urls = sources.split(/\r?\n/).map(value => value.trim()).filter(Boolean).map(value => url.parse(value));
  if (verification === "verified" && !source_urls.length) {
    throw new z.ZodError([{ code:"custom", path:["source_urls"], message:"Add a source URL before marking a company verified." }]);
  }
  return { verification, source_urls, verified_at: verification === "verified" ? new Date().toISOString() : null };
}

export async function saveQueuedVerification(_previous:string | null, form:FormData): Promise<string | null> {
  const { member, store } = await requireSession();
  if (!canSell(member)) return "Your role cannot review prospects.";
  let nextId: string | undefined;
  let message: string;
  try {
    const entry = z.object({
      id, verification:verificationStatus, source_urls:text(6000),
      expected_status:z.enum(["unverified","partial"]), expected_sources:z.string().max(30000),
    }).parse(Object.fromEntries(form));
    const fields = verificationFields(entry.verification,entry.source_urls);
    const queue = verificationQueue(await store.snapshot());
    const position = queue.findIndex(item => item.company.id === entry.id);
    const company = queue[position]?.company;
    if (!company || company.verification !== entry.expected_status
      || company.source_urls.join("\n") !== entry.expected_sources
      || !await store.saveQueuedVerification(company,fields)) {
      return "This prospect changed while you were reviewing it. Refresh the queue before saving again.";
    }
    nextId = (queue[position + 1] ?? (position > 0 ? queue[0] : undefined))?.company.id;
    message = entry.verification === "verified"
      ? "Prospect verified and removed from the queue."
      : "Review saved. The prospect is still in the queue for another pass.";
  } catch (error) {
    return dbMessage(error);
  }
  revalidatePath("/", "layout");
  const params = new URLSearchParams({ saved:message });
  if (nextId) params.set("prospect",nextId);
  redirect(`/verification?${params}`);
}

export async function signIn(form: FormData) {
  const values = z.object({ email: z.email().max(254), password: z.string().min(1).max(256) }).safeParse(Object.fromEntries(form));
  const client = await supabase();
  if (!values.success || !client) redirect("/login?error=Sign-in+is+unavailable+or+the+credentials+are+invalid.");
  const { error } = await client.auth.signInWithPassword(values.data);
  if (error) redirect("/login?error=Sign-in+failed.+Check+your+credentials.");
  const session = await currentSession();
  if (!session) {
    await client.auth.signOut();
    redirect("/login?error=This+account+does+not+have+Studio+access.");
  }
  redirect("/overview");
}

export async function openDemo(form: FormData) {
  if (!demoEnabled()) redirect("/login");
  const teammate = findDemoTeammate(form.get("teammate"));
  if (!teammate) redirect("/login?error=Choose+a+teammate+to+continue.");
  (await cookies()).set(demoCookie(), teammate.key, { httpOnly: true, sameSite: "strict", path: "/", maxAge: 3600 * 8 });
  redirect("/overview");
}

export async function signOut() {
  if (demoEnabled()) (await cookies()).delete(demoCookie());
  else await (await supabase())?.auth.signOut();
  redirect("/login");
}

export async function changePassword(form:FormData) {
  const session = await requireSession();
  const client = await supabase();
  if (session.demo || !client) redirect("/settings?error=Password+changes+require+a+hosted+account.");
  const values = z.object({ current:z.string().min(1).max(256), password:z.string().min(12).max(256), confirm:z.string() })
    .refine(input=>input.password===input.confirm && input.password!==input.current).safeParse(Object.fromEntries(form));
  if (!values.success) redirect("/settings?error=Choose+a+different+password+of+at+least+12+characters+and+confirm+it.");
  const { data } = await client.auth.getUser();
  if (!data.user?.email) redirect("/login");
  const confirmation = await client.auth.signInWithPassword({email:data.user.email,password:values.data.current});
  if (confirmation.error) redirect("/settings?error=Current+password+could+not+be+verified.");
  const { error } = await client.auth.updateUser({password:values.data.password});
  if (error) redirect("/settings?error=Password+could+not+be+updated.+Check+your+workspace+password+policy.");
  redirect("/settings?saved=Password+changed.");
}

export async function mutate(form: FormData) {
  const { member, store } = await requireSession();
  const returnTo = safePath(form.get("return_to"));
  const command = form.get("command");
  const values = Object.fromEntries(form);
  const salesCommands = ["referral","inquiry-triage","company","prospect-review","prospect-call","prospect-outreach","contact","lead","qualification","deal","convert","client","handoff-create","handoff-link","handoff-update"];
  if (!canWrite(member) || (typeof command === "string" && salesCommands.includes(command) && !canSell(member))) {
    redirect(notify(returnTo,"error","Your role cannot make this change."));
  }
  let saved = "Saved.";
  let destination = returnTo;
  const fromCallQueue = returnTo === "/ready-to-call";
  try {
    switch (command) {
      case "company": {
        const entry = z.object({
          id: optionalId, name: required(), industry: text(), category: text(), city: text(), region: text(), province: text(40),
          website: url, company_size: text(100), source: text(), source_urls: text(6000), researched_on: optionalDate,
          verification: verificationStatus, owner_id: optionalId, notes: text(6000), ai_findings: text(3000), tags: text(600),
          prospect_priority: z.enum(["","high","normal","low"]).optional(),
          ecommerce: z.enum(["unknown","observed","not_observed"]), latitude: coordinates, longitude: coordinates, coordinate_source: url,
        }).parse(values);
        const { id: record, verification, source_urls, tags, ...fields } = entry;
        await store.save("companies", { ...fields, ...verificationFields(verification, source_urls), tags: tags.split(",").map(value => value.trim()).filter(Boolean) }, record ?? undefined);
        saved = "Company saved.";
        break;
      }
      case "referral": {
        const {op,payload} = referralOperation(values);
        if (op==="inquiry-archive" || op==="inquiry-restore") {
          const archive = op==="inquiry-archive";
          await store.rpc("studio_set_inquiry_archive",{p_id:payload.id,p_archive:archive});
          saved = archive ? "Inquiry archived. You can restore it from Archived inquiries in Referral Partners." : "Inquiry restored.";
          break;
        }
        if ((op==="approve" || op==="paid") && member.role!=="admin") {
          throw new z.ZodError([{code:"custom",path:[],message:"Only a Studio administrator can approve or record payment."}]);
        }
        await store.referralCommand(op,payload);
        saved = "Referral workspace updated.";
        break;
      }
      case "inquiry-triage": {
        const entry = z.object({
          id, company_id:optionalId, company_name:text(), owner_id:id, due_on:z.iso.date(), next_action:required(),
        }).refine(row => row.company_id || row.company_name, "Choose an existing company or enter a name for a new company.").parse(values);
        const company = await store.rpc("studio_triage_inquiry",{
          p_inquiry:entry.id, p_company:entry.company_id, p_company_name:entry.company_name,
          p_owner:entry.owner_id, p_due:entry.due_on, p_next:entry.next_action,
        });
        destination = `/companies/${company}`;
        saved = "Inquiry saved to the company timeline and follow-up assigned.";
        break;
      }
      case "prospect-review": {
        const entry = z.object({ id, verification: verificationStatus, source_urls: text(6000) }).parse(values);
        await store.save("companies", verificationFields(entry.verification, entry.source_urls), entry.id);
        saved = "Prospect verification updated.";
        break;
      }
      case "contact": {
        const { id: record, ...entry } = z.object({
          id: optionalId, company_id: id, name: required(), role: text(), email: z.union([z.email().max(254), z.literal("")]),
          phone: text(40), preferred_channel: z.enum(["none","email","phone","meeting"]), source: text(500), eligibility_notes: text(2500),
        }).parse(values);
        await store.save("contacts",entry,record ?? undefined);
        saved = "Contact saved.";
        break;
      }
      case "lead": {
        const entry = z.object({ company_id: id, title: required(), owner_id: optionalId, next_action: required(300), follow_up_on: optionalDate, value_cents: cents, request_id:id }).parse(values);
        const deal = await store.rpc("studio_add_opportunity",{
          p_company:entry.company_id, p_title:entry.title, p_owner:entry.owner_id, p_next:entry.next_action,
          p_due:entry.follow_up_on, p_value:entry.value_cents, p_request:entry.request_id,
        });
        destination = `/deals/${deal}`;
        saved = "Opportunity created.";
        break;
      }
      case "qualification": {
        const { id: record, ...entry } = z.object({
          id, problem: text(3000), evidence: text(3000), possible_service: text(300), discovery_questions: text(3000),
          confidence: z.enum(["unknown","low","medium","high"]), priority: z.enum(["low","normal","high"]),
          contactability: z.enum(["unknown","channel_found","reviewed","do_not_contact"]),
        }).parse(values);
        await store.save("leads",entry,record);
        saved = "Qualification saved.";
        break;
      }
      case "deal": {
        const { id: record, ...entry } = z.object({
          id, title: required(), stage: z.enum(Object.keys(stages)), owner_id: optionalId, primary_contact_id: optionalId,
          value_cents: cents, next_action: required(300), follow_up_on: optionalDate, lost_reason: text(1600),
        }).parse(values);
        if (entry.stage === "lost" && !entry.lost_reason) throw new z.ZodError([{ code:"custom", path:["lost_reason"], message:"Add a lost reason before closing this deal." }]);
        await store.save("deals", { ...entry, lost_reason: entry.stage === "lost" ? entry.lost_reason : "" }, record);
        saved = "Opportunity updated.";
        break;
      }
      case "convert": {
        const client = await store.rpc("studio_convert_deal", { p_deal: id.parse(values.id) });
        destination = `/clients/${client}`;
        saved = "Won deal linked to the client.";
        break;
      }
      case "handoff-create":
      case "handoff-link": {
        const deal = id.parse(values.deal_id);
        const project = command === "handoff-link" ? id.parse(values.project_id) : null;
        const start = project ? null : z.object({
          scope:required(6000), owner_id:id, target_on:optionalDate,
        }).parse(values);
        const delivery = await store.rpc("studio_start_handoff", {
          p_deal:deal, p_project:project, p_scope:start?.scope ?? "", p_owner:start?.owner_id ?? null,
          p_target_on:start?.target_on ?? null,
        });
        destination = `/projects/${delivery}`;
        saved = "Delivery handoff saved and available on the assigned project.";
        break;
      }
      case "handoff-update": {
        const entry = z.object({
          id, revision:z.coerce.number().int().positive(),
          approved_on:optionalDate, approval_reference:text(500), launched_on:optionalDate,
          renewal_mode:z.enum(["account","none"]), renewal_on:optionalDate,
        })
          .refine(row => Boolean(row.approved_on) === Boolean(row.approval_reference), "Enter both the approval date and reference.")
          .refine(row => !row.launched_on || (row.approved_on && row.approved_on <= row.launched_on), "Record client approval on or before launch.")
          .refine(row => [row.approved_on,row.launched_on].every(date => !date || date <= today()), "Approval and actual launch dates cannot be in the future.")
          .refine(row => row.renewal_mode === "account" || !row.renewal_on, "Choose account renewal to save a renewal date.").parse(values);
        await store.rpc("studio_update_handoff", {
          p_id:entry.id, p_revision:entry.revision, p_approved_on:entry.approved_on, p_approval_reference:entry.approval_reference,
          p_launched_on:entry.launched_on, p_renewal_not_required:entry.renewal_mode === "none", p_renewal_on:entry.renewal_on,
        });
        saved = "Delivery checklist updated.";
        break;
      }
      case "prospect-call": {
        const entry = z.object({
          company_id:id, request_id:id, outcome:z.enum(["connected","voicemail","no-answer","not-interested","wrong-number"]),
          note:text(5000), due_on:optionalDate, next_action:text(160),
        }).refine(input => input.due_on ? input.due_on >= today() : !input.next_action, {
          message:"Enter a follow-up date of today or later, or leave both follow-up fields blank.",
        }).parse(values);
        if (fromCallQueue) {
          const data = await store.snapshot();
          const queue = readyToCallQueue(data);
          const position = queue.findIndex(({company}) => company.id === entry.company_id);
          const replay = data.activities.some(activity => activity.outreach_request_id === entry.company_id && activity.created_by === member.user_id);
          if (position < 0 && !replay) throw new Error("Prospect no longer ready");
          const next = nextReadyProspect(queue,position);
          if (next) destination = `/ready-to-call?prospect=${next}`;
        }
        await store.rpc("studio_log_prospect_call",{
          p_company:entry.company_id, p_request:fromCallQueue ? entry.company_id : entry.request_id, p_outcome:entry.outcome,
          p_note:entry.note, p_due:entry.due_on, p_next:entry.next_action,
        });
        saved = entry.due_on ? "Call logged and follow-up scheduled for you." : "Call logged.";
        break;
      }
      case "prospect-outreach": {
        const entry = z.object({
          company_id:id, outreach:z.enum(["archive","restore","do-not-contact"]), phone:text(80), note:text(2000),
        }).parse(values);
        if (fromCallQueue) {
          const queue = readyToCallQueue(await store.snapshot());
          const position = queue.findIndex(({company}) => company.id === entry.company_id);
          const next = nextReadyProspect(queue,position);
          if (next) destination = `/ready-to-call?prospect=${next}`;
        }
        await store.rpc("studio_set_prospect_outreach",{
          p_company:entry.company_id, p_action:entry.outreach, p_phone:entry.phone, p_note:entry.note,
        });
        saved = entry.outreach === "archive" ? "Prospect archived."
          : entry.outreach === "restore" ? "Prospect restored. Any Do not contact restriction still applies."
          : "Do not contact recorded. This company is off the active outreach list.";
        break;
      }
      case "activity": {
        const entry = z.object({ company_id: id, contact_id:optionalId, deal_id: optionalId, project_id: optionalId,
          kind: z.enum(["call","meeting","email","note"]), body: required(6000) }).parse(values);
        await store.save("activities",entry);
        saved = "Activity recorded.";
        break;
      }
      case "task": {
        const { id: record, ...entry } = z.object({ id: optionalId, company_id:id, deal_id:optionalId,project_id:optionalId,
          title:required(), description:text(3000), due_on:z.iso.date(), owner_id:optionalId }).parse(values);
        await store.save("tasks",entry,record ?? undefined);
        saved = "Task saved.";
        break;
      }
      case "task-finish": {
        const task = id.parse(values.id);
        const next = "title" in values
          ? z.object({ title:required(), owner_id:id, due_on:z.iso.date() }).parse(values)
          : null;
        await store.rpc("studio_finish_follow_up",{
          p_id:task, p_title:next?.title ?? null, p_due:next?.due_on ?? null, p_owner:next?.owner_id ?? null,
        });
        saved = next ? "Follow-up completed and next action scheduled." : "Follow-up completed.";
        break;
      }
      case "task-toggle":
      case "milestone-toggle": {
        await store.save(command === "task-toggle" ? "tasks" : "milestones", { completed: z.enum(["true","false"]).parse(values.completed) === "true" }, id.parse(values.id));
        saved = "Status updated.";
        break;
      }
      case "client": {
        const { id: record, ...entry } = z.object({ id, primary_contact_id:optionalId, owner_id:optionalId, contract_url:url,
          support_plan_id:z.union([z.enum(["essential","business","partner"]),z.literal("")]).transform(value => value || null),
          support_start:optionalDate, renewal_on:optionalDate, support_terms:text(6000) }).parse(values);
        await store.save("clients",entry,record);
        saved = "Client details saved.";
        break;
      }
      case "project": {
        const { id: record, ...entry } = z.object({ id:optionalId, client_id:id, name:required(), description:text(2000), scope:text(6000), owner_id:optionalId,
          stage:z.enum(Object.keys(projectStages)), due_on:optionalDate, document_url:url, communication_notes:text(6000) }).parse(values);
        await store.save("projects",entry,record ?? undefined);
        saved = "Project saved.";
        break;
      }
      case "milestone": {
        const entry = z.object({ project_id:id, title:required(), due_on:optionalDate }).parse(values);
        await store.save("milestones",entry);
        saved = "Milestone added.";
        break;
      }
      case "site": {
        const { id: record, tls_check, ...entry } = z.object({ id:optionalId, client_id:id, project_id:optionalId, name:required(),
          url: url.refine(Boolean,"A site URL is required."), hosting:text(), tech_stack:text(500), domain_owner:text(), health_url:url,
          expected_text:text(400), tls_check:z.string().optional() }).parse(values);
        await store.save("sites",{ ...entry, tls_check:tls_check === "on" },record ?? undefined);
        saved = "Website inventory saved.";
        break;
      }
      case "profile": {
        const name = required(100).parse(values.name);
        const criteria = Object.fromEntries(criteriaKeys.flatMap(key => {
          const field = text(160).parse(values[key]);
          return field ? [[key,field]] : [];
        }));
        await store.save("saved_profiles", { name, criteria });
        saved = "Prospect profile saved.";
        break;
      }
      case "profile-remove": {
        await store.removeProfile(id.parse(values.id));
        saved = "Profile removed.";
        break;
      }
      default: throw new Error("Unknown operation");
    }
  } catch (error) {
    const message = error instanceof Error && error.message === "Prospect no longer ready"
      ? "This prospect is no longer in Ready to Call. Review the current queue before continuing."
      : dbMessage(error);
    redirect(notify(returnTo,"error",message));
  }
  revalidatePath("/", "layout");
  redirect(notify(destination,"saved",saved));
}

export type ImportResult = { message: string; errors: { row: number; issue: string }[]; imported: number; merged: number };
export async function commitImport(_previous: ImportResult, form: FormData): Promise<ImportResult> {
  const { store, member } = await requireSession();
  const raw = form.get("rows");
  if (!canSell(member) || typeof raw !== "string" || Buffer.byteLength(raw) > maxCsvBytes) {
    return { message:"This upload is unavailable or exceeds the size limit.", errors:[], imported:0, merged:0 };
  }
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { rows = null; }
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > maxImportRows) {
    return { message:`Include 1–${maxImportRows} data rows.`,errors:[],imported:0,merged:0 };
  }
  const result: ImportResult = { message:"Import complete.", errors:[], imported:0, merged:0 };
  try {
    const batch = importPreview(rows, await store.companyIdentities()).map(row => {
      if (!row.issue && row.data?.file_name) return { data:row.data };
      result.errors.push({ row:row.row, issue:row.issue || "Select the source file again before importing this row." });
      return { skip:true };
    });
    if (batch.every(row => row.skip)) return { ...result,message:"No changes made." };
    const applied = await store.importBatch(batch);
    if (applied.limited) return { ...result,message:"Wait a minute before retrying this import." };
    result.imported = applied.imported;
    result.merged = applied.merged;
    result.errors.push(...applied.errors);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    const message = code === "PGRST202" || code === "42883"
      ? "Apply the prospect import database migrations before uploading. No companies were changed."
      : "Studio could not complete this import. Review the company list before retrying.";
    return {message,errors:[],imported:0,merged:0};
  }
  revalidatePath("/", "layout");
  return result;
}
