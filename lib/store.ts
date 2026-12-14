import { readFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company, DealHandoff, Member, Snapshot } from "./model";
import { localMode } from "./config";
import type { HealthData, MonitorCheck, MonitorIncident } from "./monitoring";

import type { InquiryServiceOperation, ReferralSnapshot, SalesInbox } from "./referrals";

type Table = "companies" | "contacts" | "leads" | "deals" | "activities" | "tasks" | "clients" | "projects" | "milestones" | "sites" | "saved_profiles";
type Payload = Record<string, unknown>;
const globalDb = globalThis as typeof globalThis & { studioDatabases?: Map<string, Promise<PGlite>> };

async function initLocal(mode: NonNullable<ReturnType<typeof localMode>>) {
  const { PGlite } = await import("@electric-sql/pglite");
  const instance = process.env.STUDIO_QA_INSTANCE;
  const localFolder = mode==="qa" && instance && /^[a-z0-9-]{1,30}$/.test(instance)
    ? "qa-"+instance : mode==="samples" ? "postgres" : mode;
  const storage = join(process.cwd(), ".studio", localFolder);
  await mkdir(storage, { recursive: true });
  const db = await PGlite.create(storage);
  const { rows } = await db.query<{ exists: boolean }>("select to_regclass('public.studio_members') is not null as exists");
  const migrations = join(process.cwd(), "supabase", "migrations");
  const versions = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  await db.transaction(async tx => {
    if (!rows[0].exists) await tx.exec(await readFile(join(process.cwd(),"lib/demo-bootstrap.sql"),"utf8"));
    else await tx.exec("do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if; end $$;");
    await tx.exec("create table if not exists public.studio_demo_versions (version text primary key)");
    if (rows[0].exists) await tx.query("insert into public.studio_demo_versions values ($1) on conflict do nothing", [versions[0]]);
    const applied = new Set((await tx.query<{version:string}>("select version from public.studio_demo_versions")).rows.map(row => row.version));
    for (const version of versions.filter(version => !applied.has(version))) {
      await tx.exec(await readFile(join(migrations,version),"utf8"));
      await tx.query("insert into public.studio_demo_versions values ($1)", [version]);
    }
    if (!rows[0].exists) {
      await tx.exec(await readFile(join(process.cwd(),"lib/local-members.sql"),"utf8"));
      if (mode === "samples") await tx.exec(await readFile(join(process.cwd(),"lib/demo-seed.sql"),"utf8"));
    }
  });
  return db;
}

async function localDatabase(mode: NonNullable<ReturnType<typeof localMode>>) {
  const databases = globalDb.studioDatabases ??= new Map<string, Promise<PGlite>>();
  if (!databases.has(mode)) databases.set(mode, initLocal(mode).catch(error => { databases.delete(mode); throw error; }));
  return databases.get(mode)!;
}

export async function localInquiryService<T>(op: InquiryServiceOperation, args: Record<string,unknown>) {
  if (localMode()!=="qa") throw new Error("Local inquiry storage requires QA mode");
  const db = await localDatabase("qa");
  return db.transaction(async tx => {
    await tx.exec("set local role service_role");
    const result = op==="studio_referral_code_active"
      ? await tx.query<{data:T}>("select public.studio_referral_code_active($1) as data", [args.p_code])
      : await tx.query<{data:T}>(`select public.${op}($1::jsonb) as data`, [JSON.stringify(args.p_data)]);
    return result.rows[0].data;
  });
}

export function studioStore(userId: string, client?: SupabaseClient) {
  async function query<T>(sql: string, params: unknown[] = []) {
    const mode = localMode();
    if (client || !mode) throw new Error("Local database unavailable");
    const db = await localDatabase(mode);
    return db.transaction(async tx => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [userId]);
      return (await tx.query<T>(sql, params)).rows;
    });
  }
  return {
    async member(): Promise<Member | null> {
      if (!client) return (await query<Member>("select * from studio_members where user_id=$1", [userId]))[0] ?? null;
      const { data, error } = await client.from("studio_members").select().eq("user_id", userId).eq("active", true).maybeSingle();
      if (error) throw error;
      return data as Member | null;
    },
    async snapshot(): Promise<Snapshot> {
      if (!client) return (await query<{ snapshot: Snapshot }>("select studio_snapshot() as snapshot"))[0].snapshot;
      const { data, error } = await client.rpc("studio_snapshot");
      if (error) throw error;
      return data as Snapshot;
    },
    async referrals(): Promise<ReferralSnapshot | null> {
      if (!client) return (await query<{data:ReferralSnapshot}>("select public.studio_referrals() as data"))[0].data;
      const {data,error} = await client.rpc("studio_referrals");
      if (error?.code === "PGRST202" || error?.code === "42883") return null;
      if (error) throw error;
      return data as ReferralSnapshot;
    },
    async salesInbox(): Promise<SalesInbox | null> {
      if (!client) return (await query<{data:SalesInbox}>("select public.studio_sales_inbox() as data"))[0].data;
      const {data,error} = await client.rpc("studio_sales_inbox");
      if (error?.code === "PGRST202" || error?.code === "42883") return null;
      if (error) throw error;
      return data as SalesInbox;
    },
    async handoffs(): Promise<DealHandoff[] | null> {
      if (!client) {
        const rows = await query<{data:DealHandoff}>("select to_jsonb(h) as data from public.deal_handoffs h order by created_at desc");
        return rows.map(row => row.data);
      }
      const { data, error } = await client.from("deal_handoffs").select("*").order("created_at", { ascending:false });
      if (error?.code === "PGRST205" || error?.code === "42P01") return null;
      if (error) throw error;
      return data as DealHandoff[];
    },
    async referralCommand(op: string, fields: Payload) {
      if (!client) {
        await query("select public.studio_referral_command($1,$2::jsonb)",[op,JSON.stringify(fields)]);
        return;
      }
      const {error} = await client.rpc("studio_referral_command",{p_op:op,p_data:fields});
      if (error) throw error;
    },
    async health(): Promise<HealthData> {
      if (!client) {
        const checks = await query<MonitorCheck>("select * from public.monitoring_checks");
        const incidents = await query<MonitorIncident>("select * from public.monitoring_incidents order by opened_at desc");
        return { checks, incidents };
      }
      const [checks, incidents] = await Promise.all([
        client.from("monitoring_checks").select("*"),
        client.from("monitoring_incidents").select("*").order("opened_at", { ascending:false }),
      ]);
      if (checks.error || incidents.error) throw checks.error ?? incidents.error;
      return { checks:checks.data as MonitorCheck[], incidents:incidents.data as MonitorIncident[] };
    },
    async save(table: Table, fields: Payload, id?: string) {
      if (client) {
        const result = id
          ? await client.from(table).update(fields).eq("id", id).select("id").single()
          : await client.from(table).insert(fields);
        if (result.error) throw result.error;
        return;
      }
      const keys = Object.keys(fields);
      if (!keys.every(key => /^[a-z_]+$/.test(key))) throw new Error("Unexpected fields");
      const values = Object.values(fields);
      if (id) {
        const rows = await query(`update public.${table} set ${keys.map((key, index) => `${key}=$${index + 1}`).join(",")} where id=$${keys.length + 1} returning id`, [...values, id]);
        if (rows.length !== 1) throw new Error("Record unavailable");
        return;
      }
      await query(`insert into public.${table} (${keys.join(",")}) values (${keys.map((_, index) => `$${index + 1}`).join(",")})`, values);
    },
    async saveQueuedVerification(
      company: Pick<Company,"id" | "verification" | "source_urls">,
      fields: Pick<Company,"verification" | "source_urls" | "verified_at">,
    ) {
      if (!client) {
        const rows = await query(`
          update public.companies set verification=$1,source_urls=$2,verified_at=$3
          where id=$4 and verification=$5 and source_urls=$6
            and prospect_archived_at is null and do_not_contact_at is null returning id
        `, [fields.verification,fields.source_urls,fields.verified_at,company.id,company.verification,company.source_urls]);
        return rows.length === 1;
      }
      const currentSources = "{" + company.source_urls.map(url => '"' + url.replace(/[\\"]/g,"\\$&") + '"').join(",") + "}";
      const {data,error} = await client.from("companies").update(fields).eq("id",company.id)
        .eq("verification",company.verification).eq("source_urls",currentSources)
        .is("prospect_archived_at",null).is("do_not_contact_at",null).select("id").maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
    async removeProfile(id: string) {
      if (!client) { await query("delete from public.saved_profiles where id=$1", [id]); return; }
      const { error } = await client.from("saved_profiles").delete().eq("id", id);
      if (error) throw error;
    },
    async importBatch(rows: unknown[]) {
      type Batch = { limited: boolean; imported: number; merged: number; errors: { row:number; issue:string }[] };
      if (!client) return (await query<{ batch: Batch }>("select studio_import_prospects($1::jsonb) as batch",[JSON.stringify(rows)]))[0].batch;
      const { data,error } = await client.rpc("studio_import_prospects",{ p_rows: rows });
      if (error) throw error;
      return data as Batch;
    },
    async companyIdentities() {
      type Identity = Pick<Snapshot["companies"][number],"id" | "name" | "city" | "website">;
      if (!client) return query<Identity>("select id,name,city,website from public.companies");
      const { data,error } = await client.from("companies").select("id,name,city,website");
      if (error) throw error;
      return data as Identity[];
    },
    async rpc(name: "studio_set_prospect_outreach" | "studio_log_prospect_call" | "studio_add_opportunity" | "studio_triage_inquiry" | "studio_finish_follow_up" | "studio_convert_deal" | "studio_start_handoff" | "studio_update_handoff" | "studio_begin_monitor" | "studio_begin_robot_link" | "studio_update_incident" | "studio_set_inquiry_archive", args: Payload): Promise<string> {
      if (client) {
        const { data, error } = await client.rpc(name, args);
        if (error) throw error;
        return data as string;
      }
      const values = Object.values(args);
      const placeholder = values.map((_, index) => `$${index + 1}`).join(",");
      return (await query<{ id: string }>(`select public.${name}(${placeholder}) as id`, values))[0].id;
    },
  };
}
