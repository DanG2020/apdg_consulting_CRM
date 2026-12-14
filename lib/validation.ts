import { z } from "zod";
import { webUrl } from "./import";

export const id = z.uuid();
export const text = (limit = 160) => z.string().trim().max(limit).default("");
export const required = (limit = 160) => z.string().trim().min(1, "Complete the required fields.").max(limit);
export const optionalId = z.union([id,z.literal("")]).default("").transform(value => value || null);
export const optionalDate = z.union([z.iso.date(),z.literal("")]).default("").transform(value => value || null);
export const url = webUrl.default("");
export const cents = z.string().trim().default("0").transform(value => value || "0")
  .pipe(z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/, "Enter a valid CAD amount."))
  .transform(value => Math.round(Number(value) * 100)).pipe(z.number().max(1000000000));
export const coordinates = z.union([z.literal(""),z.coerce.number().finite()]).default("").transform(value => value === "" ? null : value);
export function dbMessage(error: unknown) {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return issue.message.startsWith("Invalid input") && issue.path.length ? `Check the ${String(issue.path[0]).replaceAll("_"," ")} field.` : issue.message;
  }
  const code = typeof error === "object" && error && "code" in error ? error.code : null;
  if (code === "23505") return "A matching record already exists. Review the current record first.";
  if (code === "23503" || code === "23514" || code === "22023") return "Check related records, dates and required details, then try again.";
  if (code === "PT409") return "This prospect is archived or marked Do not contact. Refresh the company record.";
  if (code === "42501") return "Your role cannot make this change.";
  if (code === "40001") return "Someone else updated this record. Review the current details before saving again.";
  return "Studio could not save this change. Please try again.";
}
