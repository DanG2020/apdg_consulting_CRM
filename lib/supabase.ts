import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { managedConfig } from "./config";

export async function supabase() {
  const config = managedConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          for (const { name, value, options } of values) jar.set(name, value, options);
        } catch {
          // The proxy refreshes sessions for read-only Server Component renders.
        }
      },
    },
  });
}
