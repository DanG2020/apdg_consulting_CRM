/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  distDir: process.env.NODE_ENV === "development" && process.env.STUDIO_DIST_DIR === ".next-qa" ? ".next-qa"
    : process.env.NODE_ENV === "development" && process.env.STUDIO_DIST_DIR === ".next-samples" ? ".next-samples" : ".next",
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["@electric-sql/pglite"],
  // Embedded databases belong to local workspaces and are never deployment dependencies.
  outputFileTracingExcludes: { "/*": [".studio/**/*"] },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }];
  },
};
export default config;
