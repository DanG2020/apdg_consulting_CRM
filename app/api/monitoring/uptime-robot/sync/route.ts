import { pilotConfigured } from "../../../../../lib/provider-server";
import { robotBackend, syncAuthorized } from "../../../../../lib/robot-server";
import { RobotApiError } from "../../../../../lib/uptime-robot";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request:Request) {
  const secret = process.env.MONITORING_SYNC_SECRET;
  if (!pilotConfigured("uptime_robot") || !secret || secret.length<32) return new Response(null,{status:503});
  if (!syncAuthorized(request.headers.get("authorization"),secret)) return new Response(null,{status:401});
  try {
    const result = await robotBackend().sync();
    return Response.json(result,{status:result.failed ? 502 : 200,headers:{"Cache-Control":"no-store"}});
  } catch (cause) {
    const limited = cause instanceof RobotApiError && cause.status===429;
    return new Response(null,{status:limited ? 429 : 502,headers:{"Cache-Control":"no-store"}});
  }
}
