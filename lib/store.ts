import { readFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Member, Snapshot } from "./model";
import { localMode } from "./config";
import type { HealthData, MonitorCheck, MonitorIncident } from "./monitoring";

type Table = "companies" | "contacts" | "leads" | "deals" | "activities" | "tasks" | "clients" | "projects" | "milestones" | "sites" | "saved_profiles";
type Payload = Record<string, unknown>;
const globalDb = globalThis as typeof globalThis & { studioDatabases?: Map<string, Promise<PGlite>> };

async function initLocal(mode: NonNullable<ReturnType<typeof localMode>>) {
  const { PGlite } = await import("@electric-sql/pglite");
  const storage = join(process.cwd(), ".studio", mode === "samples" ? "postgres" : mode);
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

export function studioStore(userId: string, client?: SupabaseClient) {
  async function query<T>(sql: string, params: unknown[] = []) {
    const mode = localMode();
    if (client || !mode) throw new Error("Local database unavailable");
    const databases = globalDb.studioDatabases ??= new Map<string, Promise<PGlite>>();
    if (!databases.has(mode)) databases.set(mode, initLocal(mode).catch(error => { databases.delete(mode); throw error; }));
    const db = await databases.get(mode)!;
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
    async rpc(name: "studio_create_lead" | "studio_convert_deal" | "studio_begin_monitor" | "studio_begin_robot_link" | "studio_update_incident", args: Payload): Promise<string> {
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
