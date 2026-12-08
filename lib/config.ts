export function managedConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export function demoEnabled() {
  return process.env.NODE_ENV === "development" && process.env.STUDIO_LOCAL_DEMO === "1" && !managedConfig();
}

export function localMode(): "samples" | "qa" | "workspace" | null {
  if (!demoEnabled()) return null;
  if (process.env.STUDIO_SAMPLE_DATA === "1") return "samples";
  if (process.env.STUDIO_QA === "1") return "qa";
  return "workspace";
}
