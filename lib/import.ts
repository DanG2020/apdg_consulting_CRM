import { z } from "zod";

export const importColumns = [
  ["name","Business name"], ["industry","Industry"], ["category","Business category"], ["city","City"],
  ["region","Region"], ["province","Province"], ["website","Website"], ["source","Lead source"],
  ["source_url","Source URL"], ["researched_on","Reported research date (YYYY-MM-DD)"], ["verified_at","Verified on (YYYY-MM-DD)"],
  ["verification","Verification status"], ["notes","Company notes"], ["ai_findings","AI findings (unverified)"],
  ["research_findings","Research findings"], ["website_pain_score","Website pain score"],
  ["ability_to_pay","Ability to pay (inferred, 1–5)"], ["google_rating","Google rating (unverified)"],
  ["google_reviews","Google review count (unverified)"], ["public_phone","Public business phone"],
  ["street_address","Business address"], ["original_fit","Original fit category"], ["fit_notes","Fit notes"],
  ["reported_stage","Source pipeline stage"],
] as const;
export const maxImportRows = 250;
export const maxCsvBytes = 256 * 1024;
export const maxXlsxBytes = 512 * 1024;

const aliases: Partial<Record<typeof importColumns[number][0], string[]>> = {
  name:["companyname","company","business"], website:["websiteurl","url","domain"], city:["municipality","cityorarea","area"],
  industry:["industrygroup","nichegroup"], category:["industryniche","niche"], source:["researchsource"],
  source_url:["sourceurl","evidenceurl"], researched_on:["researchdate","researcheddate"], verified_at:["verifiedon","verificationdate"],
  research_findings:["problemsfound"], website_pain_score:["webpainscore"], ability_to_pay:["abilitytopayinferred1to5","abilitytopay15inference"],
  google_rating:["googleratingunverified"], google_reviews:["googlereviews","googlereviewcountunverified"],
  public_phone:["publicphone"], street_address:["address"], original_fit:["researchpriority","fit","fitcategory"],
  fit_notes:["fitnote"], reported_stage:["pipelinestage"], notes:["notes","researchnotes"],
};
const normalized = (name:string) => name.toLowerCase().replace(/[^a-z0-9]/g,"");
export function matchImportColumns(headers:string[]) {
  return Object.fromEntries(importColumns.map(([key,label]) => {
    const choices = [normalized(key),normalized(label),...(aliases[key] ?? [])];
    return [key,String(headers.findIndex(name=>choices.includes(normalized(name))))];
  }));
}
export const webUrl = z.string().trim().max(2048).refine(value => {
  if (!value) return true;
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}, "Use a complete http:// or https:// URL.");
const short = z.string().trim().max(160).optional().default("");
const date = z.union([z.iso.date(),z.literal("")]).optional().default("");
const optionalWebsite = z.preprocess(value =>
  typeof value==="string" && /^(?:\(none\)|none|n\/a|no website|[-–—])$/i.test(value.trim()) ? "" : value,
  webUrl.optional().default(""));
const numberCell = z.union([z.number(),z.string().trim().regex(/^\d+(?:\.\d+)?$/).transform(Number)]);
const optionalNumber = (range:z.ZodNumber) => z.union([z.literal("").transform(()=>null),z.null(),numberCell.pipe(range)]).optional().default(null);
const neutralVerification = (value:string) => {
  const state = value.trim().toLowerCase();
  return ["","needs independent verification","needs verification","unconfirmed"].includes(state) ? "unverified" : state;
};
export const importRow = z.object({
  name: z.string().trim().min(1,"Business name is required").max(160), industry: short, category: short, city: short, region: short,
  province: short, website: optionalWebsite, source: short, source_url: webUrl.optional().default(""),
  researched_on: date, verified_at: date,
  verification: z.string().transform(neutralVerification).pipe(z.enum(["unverified","partial","verified"])).default("unverified"),
  notes: z.string().trim().max(2000).optional().default(""),
  ai_findings: z.string().trim().max(3000).optional().default(""),
  research_findings: z.string().trim().max(3000).optional().default(""),
  website_pain_score: optionalNumber(z.number().min(0).max(100)),
  ability_to_pay: optionalNumber(z.number().int().min(1).max(5)),
  google_rating: optionalNumber(z.number().min(0).max(5)),
  google_reviews: optionalNumber(z.number().int().nonnegative().max(2147483647)),
  public_phone: z.string().trim().max(80).optional().default(""),
  street_address: z.string().trim().max(300).optional().default(""),
  original_fit: short, fit_notes: z.string().trim().max(2000).optional().default(""), reported_stage: short,
  file_name: z.string().trim().max(200).optional().default(""), sheet_name: short,
  source_row: z.number().int().min(2).max(1000000).optional(),
}).refine(row => row.verification !== "verified" || (!!row.source_url && !!row.verified_at),
  { message: "Verified records need a source URL and verification date.", path: ["verification"] });
export type ImportRow = z.infer<typeof importRow>;
type Identity = { id?:string; name:string; city:string; website:string };
const nameKey = (row:Identity) => row.name.trim().replace(/\s+/g," ").toLowerCase() + ":" + row.city.trim().toLowerCase();
const hostKey = (row:Identity) => {
  try { return new URL(row.website).hostname.toLowerCase().replace(/^www\./,"").replace(/\.+$/,""); } catch { return ""; }
};
export function importPreview(rows:unknown[],existing:Identity[]) {
  const names = new Set<string>(), hosts = new Set<string>();
  return rows.map((value,index) => {
    const parsed = importRow.safeParse(value);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const label = importColumns.find(([key])=>key===issue.path[0])?.[1];
      return { row:index+1,data:null,issue:label ? `${label}: ${issue.message}` : issue.message,matches:[] as Identity[] };
    }
    const row = parsed.data;
    if (row.website) row.website = new URL(row.website).href;
    if (row.source_url) row.source_url = new URL(row.source_url).href;
    const name = nameKey(row), host = hostKey(row);
    const matches = existing.filter(item=>nameKey(item)===name || (host && hostKey(item)===host));
    const earlier = names.has(name) || (!!host && hosts.has(host));
    names.add(name);
    if (host) hosts.add(host);
    return { row:index+1,data:row,matches:earlier ? [] : matches,issue:earlier ? "Duplicate row in this file."
      : matches.length>1 ? "Name and domain match different companies. Resolve the match in Companies."
      : matches.length===1 ? "Already in Studio. Existing record will be skipped." : "" };
  });
}
