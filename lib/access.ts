import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { localMode } from "./config";
import { findDemoTeammate } from "./demo-teammates";
import { supabase } from "./supabase";
import { studioStore } from "./store";

export const demoCookie = () => `studio-local-${localMode() ?? "disabled"}`;

export const currentSession = cache(async () => {
  const mode = localMode();
  if (mode) {
    const teammate = findDemoTeammate((await cookies()).get(demoCookie())?.value);
    if (!teammate) return null;
    const store = studioStore(teammate.userId);
    const member = await store.member();
    return member ? { store, member, demo: true, mode } : null;
  }
  const client = await supabase();
  if (!client) return null;
  const { data, error } = await client.auth.getClaims();
  const id = data?.claims.sub;
  if (error || typeof id !== "string") return null;
  const store = studioStore(id, client);
  const member = await store.member();
  return member ? { store, member, demo: false, mode: null } : null;
});

export async function requireSession() {
  const session = await currentSession();
  if (!session) redirect("/login");
  return session;
}
