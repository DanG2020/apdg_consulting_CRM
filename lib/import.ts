import { z } from "zod";

export const importColumns = [
  ["name","Business name"], ["industry","Industry"], ["category","Business category"], ["city","City"],
  ["region","Region"], ["province","Province"], ["website","Website"], ["source","Lead source"],
  ["source_url","Source URL"], ["researched_on","Researched date (YYYY-MM-DD)"], ["verified_at","Verified on (YYYY-MM-DD)"],
  ["verification","Verification status"], ["notes","Research notes"], ["ai_findings","AI findings (unverified)"],
] as const;
export const maxImportRows = 100;
export const maxCsvBytes = 256 * 1024;

export const webUrl = z.string().trim().max(2048).refine(value => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}, "Use a complete http:// or https:// URL.");
const short = z.string().trim().max(160).optional().default("");
const date = z.union([z.iso.date(),z.literal("")]).optional().default("");
export const importRow = z.object({
  name: z.string().trim().min(1,"Business name is required").max(160), industry: short, category: short, city: short, region: short,
  province: short, website: webUrl.optional().default(""), source: short, source_url: webUrl.optional().default(""),
  researched_on: date, verified_at: date,
  verification: z.string().trim().toLowerCase().transform(value => value || "unverified").pipe(z.enum(["unverified","partial","verified"])).default("unverified"),
  notes: z.string().trim().max(2000).optional().default(""),
  ai_findings: z.string().trim().max(3000).optional().default(""),
}).refine(row => row.verification !== "verified" || (!!row.source_url && !!row.verified_at),
  { message: "Verified records need a source URL and verification date.", path: ["verification"] });
export type ImportRow = z.infer<typeof importRow>;
type Identity = { id?: string; name: string; city: string; website: string };
export const nameKey = (row: Identity) => row.name.trim().replace(/\s+/g," ").toLowerCase() + ":" + row.city.trim().toLowerCase();
export const hostKey = (row: Identity) => {
  try { return new URL(row.website).hostname.toLowerCase().replace(/^www\./,"").replace(/\.+$/,""); } catch { return ""; }
};
export function importPreview(rows: unknown[], existing: Identity[]) {
  const names = new Set<string>(), hosts = new Set<string>();
  return rows.map((value, index) => {
    const parsed = importRow.safeParse(value);
    if (!parsed.success) return { row: index + 1, data: null, issue: parsed.error.issues[0].message, matches: [] as Identity[] };
    const name = nameKey(parsed.data), host = hostKey(parsed.data);
    const matches = existing.filter(item => nameKey(item) === name || (host && hostKey(item) === host));
    const earlier = names.has(name) || (!!host && hosts.has(host));
    names.add(name);
    if (host) hosts.add(host);
    return { row: index + 1, data: parsed.data, matches: earlier ? [] : matches, issue: earlier ? "Duplicate row in this file."
      : matches.length > 1 ? "Name and domain match different companies. Resolve the match in Companies."
      : matches.length === 1 ? "Already in Studio. Skip or merge research." : "" };
  });
}
