function isPublicSupabaseKey(key: string) {
  if (key.startsWith("sb_publishable_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role === "anon";
  } catch { return false; }
}

export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key || !isPublicSupabaseKey(key)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  } catch { return null; }
  return { url, key };
}

export function siteUrl() {
  const preview = process.env.VERCEL_ENV === "preview";
  const deploymentHost = preview
    ? process.env.VERCEL_URL
    : process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const deploymentOrigin = deploymentHost ? `https://${deploymentHost}` : undefined;
  const candidates = preview ? [deploymentOrigin, configured] : [configured, deploymentOrigin];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) continue;
      // A local .env copied to Vercel must never send confirmation links to localhost.
      if (local && (process.env.VERCEL || deploymentHost)) continue;
      if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
    } catch { /* Try the trusted deployment environment instead of a request Host header. */ }
  }
  if (!process.env.VERCEL && !deploymentHost && process.env.NODE_ENV !== "production" && !configured) return "http://127.0.0.1:3000";
  throw new Error("Configure NEXT_PUBLIC_SITE_URL com a URL HTTPS da aplicação.");
}
