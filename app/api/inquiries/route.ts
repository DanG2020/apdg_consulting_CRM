import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localMode } from "../../../lib/config";
import { inquiryAlertCommand, referralCode, websiteInquiry, type InquiryServiceOperation } from "../../../lib/referrals";
import { localInquiryService } from "../../../lib/store";

export const runtime = "nodejs";
const MAX_BYTES = 18_000;

function authorized(request: Request) {
  const expected = process.env.STUDIO_INQUIRY_TOKEN;
  if (!expected || expected.length < 32) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const reference = Buffer.from("Bearer " + expected);
  return given.length === reference.length && timingSafeEqual(given, reference);
}

async function service<T>(operation: InquiryServiceOperation, parameter: Record<string,unknown>) {
  if (localMode()==="qa") return localInquiryService<T>(operation, parameter);
  const address = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!address || !key) throw new Error("Inquiry storage unavailable");
  const client = createClient(address,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error} = await client.rpc(operation,parameter);
  if (error) throw error;
  return data as T;
}

const json = (body: object, status = 200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function GET(request: Request) {
  if (!authorized(request)) return json({accepted:false},401);
  const input = referralCode.safeParse(new URL(request.url).searchParams.get("ref"));
  if (!input.success) return json({active:false});
  try {
    return json({active:await service<boolean>("studio_referral_code_active",{p_code:input.data})});
  } catch {
    return json({active:false},503);
  }
}

async function parseBody(request:Request) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get("content-length"))>MAX_BYTES) throw new Error("Invalid body");
  const chunks:Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>MAX_BYTES) {
        await reader.cancel().catch(()=>undefined);
        throw new Error("Body too large");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { reader.releaseLock(); }
}

export async function POST(request: Request) {
  if (!authorized(request)) return json({accepted:false},401);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="application/json") return json({accepted:false},415);
  let payload;
  try { payload=websiteInquiry.safeParse(await parseBody(request)); }
  catch { return json({accepted:false},400); }
  if (!payload.success) return json({accepted:false},422);
  try {
    const operation = payload.data.notify && !payload.data.intent
      ? "studio_receive_inquiry_with_alert" : "studio_receive_inquiry";
    await service(operation,{p_data:payload.data});
    return json({accepted:true},202);
  } catch {
    console.error("Studio inquiry storage failed",{reference:payload.data.reference});
    return json({accepted:false},503);
  }
}

export async function PATCH(request: Request) {
  if (!authorized(request)) return json({accepted:false},401);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="application/json") return json({accepted:false},415);
  let payload;
  try { payload=inquiryAlertCommand.safeParse(await parseBody(request)); }
  catch { return json({accepted:false},400); }
  if (!payload.success) return json({accepted:false},422);
  try {
    return json(await service<object>("studio_inquiry_alert",{p_data:payload.data}));
  } catch {
    console.error("Studio inquiry alert update failed",{reference:payload.data.reference,action:payload.data.action});
    return json({accepted:false},503);
  }
}
