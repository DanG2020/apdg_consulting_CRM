import { z } from "zod";
import { cents, id, optionalDate, optionalId, required, text, url } from "./validation";

type WebsiteInquiryRecord = {
  id:string; person:string; business:string; email:string; phone:string; website:string; description:string;
  intent:string; industry:string; source_route:string; partner_id:string | null; attribution:string;
  received_at:string; company_id:string | null; referral_id:string | null; archived_at?:string | null;
  service:string; budget:string; start_date:string | null;
};

type InboxInquiry = WebsiteInquiryRecord & { partner_name:string | null; triage_task_id:string | null };
export type SalesInbox = { pending_count:number; pending:InboxInquiry[]; recent:InboxInquiry[] };

export type ReferralSnapshot = {
  partners: { id:string; name:string; email:string; phone:string; company:string; code:string; status:string; joined_on:string; notes:string }[];
  referrals: { id:string; partner_id:string; company_id:string; deal_id:string | null; lead_id:string | null; source:string; referred_at:string; attribution:string; status:string; notes:string; approved_cents:number; paid_cents:number; paid_on:string | null; eligible_cents:number; proposed_cents:number }[];
  inquiries: WebsiteInquiryRecord[];
  archived_inquiries?: (WebsiteInquiryRecord & { archived_at:string })[];
  events: { id:string; referral_id:string; kind:string; amount_cents:number; note:string; created_at:string; reference:string | null; actor_id:string }[];
};

export const referralCode = z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/);
const note = required(1600);
const payment = {
  id, amount:cents.refine(amount=>amount>0,"Enter an amount greater than zero."),
  reference:required(120), note,
};
const operations = z.discriminatedUnion("op",[
  z.object({op:z.literal("partner-create"),name:required(120),email:z.union([z.email().max(254), z.literal("")]),phone:text(40),company:text(160),notes:text(1600)}).refine(row=>Boolean(row.email || row.phone),"Enter a partner email or phone."),
  z.object({op:z.literal("partner-status"),id,status:z.enum(["active","paused","inactive"])}),
  z.object({op:z.literal("register"),partner_id:id,company_id:id,deal_id:optionalId,inquiry_id:optionalId,referred_on:optionalDate,notes:text(1600)}),
  z.object({op:z.literal("inquiry-link"),id,company_id:id}),
  z.object({op:z.literal("inquiry-archive"),id}),
  z.object({op:z.literal("inquiry-restore"),id}),
  z.object({op:z.literal("link"),id,deal_id:id}),
  z.object({op:z.literal("eligible"),id,note}),
  z.object({op:z.literal("reject"),id,note}),
  z.object({op:z.literal("receipt"),...payment}),
  z.object({op:z.literal("refund"),...payment}),
  z.object({op:z.literal("approve"),id,note}),
  z.object({op:z.literal("paid"),id,paid_on:z.iso.date(),reference:required(120),note}),
]);

export function referralOperation(values: Record<string,unknown>) {
  const operation = operations.parse(values);
  if (operation.op === "inquiry-archive" || operation.op === "inquiry-restore") {
    return {op:operation.op,payload:{id:operation.id}};
  }
  const {op, ...fields} = operation;
  if ("amount" in fields) {
    const {amount,...paymentFields} = fields;
    return {op, payload:{...paymentFields,amount_cents:amount}};
  }
  return {op,payload:fields};
}

export const websiteInquiry = z.object({
  reference:id,
  name:required(100),
  business:text(150),
  email:z.email().max(254),
  phone:text(35),
  website:url,
  service:text(80),
  budget:text(80),
  description:z.string().trim().min(20).max(3000),
  startDate:z.iso.date().optional(),
  intent:z.literal("partner").optional(),
  industry:z.enum(["restaurant","retail","clinic"]).optional(),
  sourceRoute:z.string().optional().transform(route => route === "/pricing" ? route : undefined),
  referralCode:referralCode.optional(),
  referralSeenAt:z.iso.datetime().optional(),
  notify:z.literal(true).optional(),
});

export type InquiryServiceOperation = "studio_referral_code_active" | "studio_receive_inquiry"
  | "studio_receive_inquiry_with_alert" | "studio_inquiry_alert";

export const inquiryAlertCommand = z.discriminatedUnion("action", [
  z.object({ action:z.literal("claim"), reference:id }),
  z.object({ action:z.literal("sent"), reference:id, lease:id, providerId:required(128) }),
  z.object({ action:z.literal("release"), reference:id, lease:id }),
]);
