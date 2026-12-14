export const stages = {
  discovered: "Discovered", researched: "Researched", contacted: "Contacted", discovery: "Discovery",
  qualified: "Qualified", proposal: "Proposal sent", won: "Won", lost: "Lost",
};
export const projectStages = {
  discovery: "Discovery", scoped: "Scoped", approved: "Approved", development: "In development",
  testing: "Testing", launched: "Launched", support: "Ongoing support",
};
export const roles = { admin: "Administrator", sales: "Sales & delivery", engineer: "Engineering", viewer: "Read only" };
export type Stage = keyof typeof stages;
export type ProjectStage = keyof typeof projectStages;
export type Member = { user_id: string; display_name: string; role: keyof typeof roles; active: boolean };
type Row = { id: string; created_at: string };
type Owned = { owner_id: string | null };
export type ProspectResearch = {
  file_name?:string; sheet_name?:string; source_row?:number; source?:string; source_url?:string;
  reported_date?:string; findings?:string; website_pain_score?:number; ability_to_pay?:number;
  google_rating?:number; google_reviews?:number; public_phone?:string; street_address?:string;
  original_fit?:string; fit_notes?:string; reported_stage?:string;
};
export type Company = Row & Owned & {
  name: string; industry: string; category: string; city: string; region: string; province: string;
  website: string; company_size: string; source: string; source_urls: string[];
  researched_on: string | null; verified_at: string | null; verification: "unverified" | "partial" | "verified";
  prospect_archived_at?: string | null; do_not_contact_at?: string | null;
  prospect_research?:ProspectResearch; prospect_priority?:""|"high"|"normal"|"low";
  notes: string; ai_findings: string; tags: string[]; ecommerce: string; latitude: number | null; longitude: number | null; coordinate_source: string;
};
export type Contact = Row & {
  company_id: string; name: string; role: string; email: string; phone: string; preferred_channel: string; source: string; eligibility_notes: string;
};
export type Lead = Row & {
  company_id: string; problem: string; evidence: string; possible_service: string; discovery_questions: string;
  confidence: string; priority: string; contactability: string;
};
export type Deal = Row & Owned & {
  company_id: string; lead_id: string | null; client_id: string | null; primary_contact_id: string | null;
  title: string; stage: Stage; value_cents: number; next_action: string; follow_up_on: string | null; lost_reason: string;
};
export type Task = Row & Owned & {
  company_id: string; deal_id: string | null; project_id: string | null;
  title: string; description: string; due_on: string; completed: boolean; call_activity_id?: string | null;
};
export type Activity = Row & {
  company_id: string; contact_id: string | null; deal_id: string | null; project_id: string | null;
  kind: "call" | "meeting" | "email" | "note"; body: string; occurred_at: string; created_by: string;
  outreach_request_id?: string | null;
};
export type Client = Row & Owned & {
  company_id: string; primary_contact_id: string | null; contract_url: string; support_plan_id: string | null;
  support_start: string | null; renewal_on: string | null; support_terms: string;
};
export type Project = Row & Owned & {
  client_id: string; name: string; description: string; scope: string; stage: ProjectStage;
  due_on: string | null; document_url: string; communication_notes: string;
};
export type DealHandoff = Row & {
  deal_id:string; client_id:string; project_id:string; approved_on:string | null; approval_reference:string;
  launched_on:string | null; renewal_not_required:boolean; revision:number; created_by:string;
};
export type Milestone = Row & { project_id: string; title: string; due_on: string | null; completed: boolean };
export type Site = Row & {
  client_id: string; project_id: string | null; name: string; url: string; hosting: string; tech_stack: string;
  domain_owner: string; health_url: string; monitoring_provider: string; monitoring_state: "planned" | "external";
  provider_monitor_id: string; expected_text: string; tls_check: boolean; monitor_error: string;
};
export type Plan = { id: string; name: string; starting_cents: number; proposed_terms: Record<string, unknown> };
export type Audit = Row & { actor_id: string | null; entity: string; entity_id: string; operation: string; old_stage: Stage | null; new_stage: Stage | null; lost_reason: string | null };
export type Snapshot = {
  members: Member[]; companies: Company[]; contacts: Contact[]; leads: Lead[]; deals: Deal[]; tasks: Task[];
  activities: Activity[]; clients: Client[]; projects: Project[]; milestones: Milestone[]; sites: Site[];
  plans: Plan[]; profiles: Profile[]; audit: Audit[];
};
export type Criteria = {
  q?: string; industry?: string; category?: string; location?: string; size?: string; website?: string;
  ecommerce?: string; need?: string; source?: string; stage?: string; owner?: string;
  lat?: string; lon?: string; radius?: string; review?:string; fit?:string; due?:string;
};
export type Profile = Row & { owner_id: string; name: string; criteria: Criteria };
export const criteriaKeys = ["q","industry","category","location","size","website","ecommerce","need","source","stage","owner","lat","lon","radius","review","fit","due"] as const;

export function scoreLead(lead: Lead, company: Company) {
  const scoreFactors: { label: string; value: number }[] = [
    { label: "Problem hypothesis recorded", value: lead.problem ? 15 : 0 },
    { label: "Evidence documented", value: lead.evidence ? 30 : 0 },
    { label: "Company sources verified", value: company.verification === "verified" ? 20 : 0 },
    { label: "Potential APDG service identified", value: lead.possible_service ? 15 : 0 },
    { label: "Discovery questions ready", value: lead.discovery_questions ? 10 : 0 },
    { label: "Contactability reviewed", value: lead.contactability === "reviewed" ? 10 : 0 },
  ];
  return { total: scoreFactors.reduce((total, factor) => total + factor.value, 0), factors: scoreFactors };
}

export const isPrimeResearch = (company:Company) => company.prospect_research?.original_fit?.trim().toLowerCase()==="prime";
export type OutreachStatus = "archived" | "do-not-contact";
export function outreachStatuses(data: Snapshot) {
  const statuses = new Map<string, OutreachStatus>();
  for (const company of data.companies) {
    if (company.do_not_contact_at) statuses.set(company.id, "do-not-contact");
    else if (company.prospect_archived_at) statuses.set(company.id, "archived");
  }
  for (const lead of data.leads) {
    if (lead.contactability === "do_not_contact") statuses.set(lead.company_id, "do-not-contact");
  }
  return statuses;
}

export function isActiveFollowUp(task: Task, status: OutreachStatus | undefined) {
  return !task.completed && (Boolean(task.project_id) || !status);
}

export function filterLeads(data: Snapshot, filter: Criteria, showInactive = false) {
  const matches = (actual: string, expected?: string) => !expected || actual.toLowerCase().includes(expected.trim().toLowerCase());
  const currentDay = today();
  const leads = new Map(data.leads.map(lead=>[lead.company_id,lead]));
  const statuses = outreachStatuses(data);
  const called = new Set(data.activities.filter(activity => activity.outreach_request_id).map(activity => activity.company_id));
  const latestDeals = new Map<string,Deal>();
  const openDeals = new Map<string,Deal>();
  for (const deal of data.deals) {
    if (!latestDeals.has(deal.company_id)) latestDeals.set(deal.company_id,deal);
    if (deal.stage === "won" || deal.stage === "lost") continue;
    const current = openDeals.get(deal.company_id);
    if (!current || (deal.follow_up_on && (!current.follow_up_on || deal.follow_up_on < current.follow_up_on))) {
      openDeals.set(deal.company_id,deal);
    }
  }
  const nextTasks = new Map<string,Task>();
  for (const task of data.tasks) {
    if (task.project_id || !isActiveFollowUp(task, statuses.get(task.company_id))) continue;
    const current = nextTasks.get(task.company_id);
    if (!current || current.due_on>task.due_on) nextTasks.set(task.company_id,task);
  }
  return data.companies.flatMap(company => {
    const lead = leads.get(company.id);
    const deal = openDeals.get(company.id) ?? latestDeals.get(company.id);
    const status = statuses.get(company.id);
    if (showInactive ? !status : (status || (!company.prospect_research?.file_name && !deal && !called.has(company.id)))) return [];
    const task = nextTasks.get(company.id);
    const dealDate = deal && !["won","lost"].includes(deal.stage) ? deal.follow_up_on : null;
    const taskFirst = task && (!dealDate || task.due_on<=dealDate);
    const followUp = taskFirst ? task.due_on : dealDate;
    const nextAction = taskFirst ? task.title : deal?.next_action || (company.verification==="verified" ? "Choose next step" : "Review source findings");
    const followUpDue = Boolean(followUp && followUp<=currentDay);
    const location = [company.city, company.region, company.province].join(" ");
    if (!matches(company.name + " " + company.tags.join(" "), filter.q) || !matches(company.industry, filter.industry)
      || !matches(company.category, filter.category) || !matches(location, filter.location)
      || (filter.size && (company.verification !== "verified" || !matches(company.company_size, filter.size)))
      || (filter.website === "present" && !company.website) || (filter.website === "missing" && !!company.website)
      || (filter.ecommerce && company.ecommerce !== filter.ecommerce)
      || !matches(lead?.problem || company.prospect_research?.findings || "", filter.need)
      || !matches(company.source, filter.source) || (filter.stage && deal?.stage !== filter.stage)
      || (filter.owner && (deal?.owner_id ?? company.owner_id) !== filter.owner)
      || (filter.review==="1" && company.verification==="verified")
      || (filter.fit==="prime" && !isPrimeResearch(company)) || (filter.due==="1" && !followUpDue)) return [];
    if (filter.lat && filter.lon && filter.radius) {
      const lat = Number(filter.lat), lon = Number(filter.lon), radius = Number(filter.radius);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(radius) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && radius > 0) {
        if (company.latitude === null || company.longitude === null) return [];
        const rad = Math.PI / 180;
        const distance = 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin((company.latitude - lat) * rad / 2) ** 2
          + Math.cos(lat * rad) * Math.cos(company.latitude * rad) * Math.sin((company.longitude - lon) * rad / 2) ** 2)));
        if (distance > radius) return [];
      }
    }
    return [{company,lead,deal,nextAction,followUp,followUpDue,status}];
  });
}

function prospectOrder(a: {company:Company}, b: {company:Company}) {
  function priority(company: Company) {
    if (company.prospect_priority === "high") return 0;
    if (company.prospect_priority === "low" || company.prospect_research?.original_fit?.trim().toLowerCase() === "exclude") return 4;
    if (isPrimeResearch(company)) return 1;
    return company.verification === "partial" ? 2 : 3;
  }
  return priority(a.company) - priority(b.company)
    || a.company.name.localeCompare(b.company.name,"en-CA")
    || a.company.id.localeCompare(b.company.id);
}

export function verificationQueue(data: Snapshot) {
  return filterLeads(data,{ review:"1" }).sort(prospectOrder);
}

function dialablePhone(value: string | undefined) {
  const display = value?.trim();
  if (!display) return null;
  const match = display.match(/^(\+?[\d .()-]+?)(?:\s*(?:x|ext\.?|#|;ext=)\s*(\d{1,8}))?$/i);
  if (!match) return null;
  const digits = match[1].replace(/\D/g, "");
  const number = match[1].startsWith("+") && /^[1-9]\d{7,14}$/.test(digits) ? "+" + digits
    : !match[1].startsWith("+") && /^\d{10}$/.test(digits) ? "+1" + digits
    : !match[1].startsWith("+") && /^1\d{10}$/.test(digits) ? "+" + digits : null;
  return number ? { display, href:"tel:" + number + (match[2] ? ";ext=" + match[2] : "") } : null;
}

export function readyToCallQueue(data: Snapshot) {
  const statuses = outreachStatuses(data);
  const covered = new Set(data.clients.map(client => client.company_id));
  for (const deal of data.deals) {
    if (deal.stage === "won" || (deal.stage !== "lost" && deal.follow_up_on)) covered.add(deal.company_id);
  }
  for (const task of data.tasks) {
    if (!task.completed && !task.project_id) covered.add(task.company_id);
  }
  for (const activity of data.activities) {
    if (activity.kind === "call" && !activity.project_id) covered.add(activity.company_id);
  }
  const contactPhones = new Map<string, {contact:Contact; phone:NonNullable<ReturnType<typeof dialablePhone>>}>();
  for (const contact of data.contacts) {
    const phone = dialablePhone(contact.phone);
    if (phone && !contactPhones.has(contact.company_id)) contactPhones.set(contact.company_id,{ contact, phone });
  }
  return data.companies.flatMap(company => {
    const excluded = company.prospect_research?.original_fit?.trim().toLowerCase() === "exclude";
    if (company.verification !== "verified" || statuses.has(company.id) || covered.has(company.id) || excluded) return [];
    const publicPhone = dialablePhone(company.prospect_research?.public_phone);
    const contact = contactPhones.get(company.id);
    if (publicPhone) return [{ company, phone:publicPhone, phoneSource:"Reported public business phone" }];
    return contact ? [{ company, phone:contact.phone, phoneSource:`Business phone · ${contact.contact.name}` }] : [];
  }).sort(prospectOrder);
}

export function nextReadyProspect(queue: ReturnType<typeof readyToCallQueue>, position: number) {
  return position >= 0 && queue.length > 1 ? queue[(position + 1) % queue.length].company.id : undefined;
}

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 2 });
export const money = (cents: number) => cad.format(cents / 100);
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const shortDate = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", timeZone: "America/Toronto" });
export const dateLabel = (date?: string | null) => date ? shortDate.format(new Date(date.length === 10 ? date + "T12:00:00-05:00" : date)) : "Unscheduled";
export const ownerName = (members: Member[], id?: string | null) => members.find(member => member.user_id === id)?.display_name ?? "Unassigned";
export const canSell = (member: Member) => member.role === "admin" || member.role === "sales";
export const canWrite = (member: Member) => member.role !== "viewer";
