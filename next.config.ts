import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const supabaseHostname = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).hostname;
  } catch {
    return null;
  }
})();

const securityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://va.vercel-scripts.com https://googleads.g.doubleclick.net https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://api.mapbox.com https://*.tiles.mapbox.com https://www.facebook.com https://www.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://ad.doubleclick.net https://storage.googleapis.com",
      "media-src 'self' blob: https://storage.googleapis.com",
      "font-src 'self'",
      "frame-src https://js.stripe.com https://hooks.stripe.com https://td.doubleclick.net https://challenges.cloudflare.com",
      "connect-src 'self' https://*.supabase.co https://api.stripe.com https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://stats.g.doubleclick.net https://connect.facebook.net https://www.facebook.com https://graph.facebook.com https://capig.datah04.com https://api.mapbox.com https://*.tiles.mapbox.com https://events.mapbox.com https://www.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://ad.doubleclick.net https://va.vercel-scripts.com https://storage.googleapis.com https://challenges.cloudflare.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  /** Native addons — must not be webpack-bundled (`.node` binaries). */
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  outputFileTracingIncludes: {
    "/api/agent/approve-brief": [
      "./public/fonts/**/*",
      "./public/hero-sauna.png",
      "./config/creative-templates.yaml",
      "./config/creative-templates/svg/**/*",
      "./node_modules/@resvg/resvg-js/**",
      "./node_modules/@resvg/resvg-js-linux-x64-gnu/**",
    ],
    "/api/agent/generate-static": [
      "./public/fonts/**/*",
      "./public/hero-sauna.png",
      "./config/creative-templates.yaml",
      "./config/creative-templates/svg/**/*",
      "./node_modules/@resvg/resvg-js/**",
      "./node_modules/@resvg/resvg-js-linux-x64-gnu/**",
    ],
    "/api/admin/agent/creative-pipeline": [
      "./public/fonts/**/*",
      "./public/hero-sauna.png",
      "./config/creative-templates.yaml",
      "./config/creative-templates/svg/**/*",
      "./node_modules/@resvg/resvg-js/**",
      "./node_modules/@resvg/resvg-js-linux-x64-gnu/**",
    ],
    "/api/admin/agent/creative-templates": [
      "./public/fonts/**/*",
      "./public/hero-sauna.png",
      "./config/creative-templates.yaml",
      "./config/creative-templates/svg/**/*",
      "./node_modules/@resvg/resvg-js/**",
      "./node_modules/@resvg/resvg-js-linux-x64-gnu/**",
    ],
  },
  outputFileTracingExcludes: {
    "*": [
      ".next/cache/**",
      ".git/**",
      ".tmp/**",
      "node_modules/@swc/**",
      "node_modules/webpack/**",
    ],
  },
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "framer-motion",
      "date-fns",
      "recharts",
      "radix-ui",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-checkbox",
      "@radix-ui/react-switch",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      ...(supabaseHostname
        ? [
            {
              protocol: "https" as const,
              hostname: supabaseHostname,
            },
          ]
        : []),
    ],
  },
  async headers() {
    /** Match authenticated / user-specific API surfaces only — keep public routes cacheable. */
    const privateApiCacheControl = "private, no-store, must-revalidate";
    return [
      {
        source: "/api/admin/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/bookings/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/profile",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/conversations/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/messages/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/saved/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/referral/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/stripe/checkout",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/stripe/connect/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/api/host/:path*",
        headers: [{ key: "Cache-Control", value: privateApiCacheControl }],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      // Links in older emails pointed at pages that don't exist.
      { source: "/dashboard/bookings/:id/review", destination: "/review/:id", permanent: false },
      { source: "/dashboard/bookings/:id", destination: "/dashboard/bookings", permanent: false },
      { source: "/dashboard/payouts", destination: "/dashboard/earnings", permanent: false },
      { source: "/dashboard/calendar", destination: "/dashboard/listings", permanent: false },
      {
        source: "/listing/:id",
        destination: "/listings/:id",
        permanent: true,
      },
      {
        // One Terms page: /legal/terms shows the active version and date from the database.
        source: "/terms",
        destination: "/legal/terms",
        permanent: true,
      },
      {
        source: "/legal/privacy",
        destination: "/privacy",
        permanent: true,
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "thrml-llc",
  project: process.env.SENTRY_PROJECT ?? "thrml",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Readable stack traces when SENTRY_AUTH_TOKEN is set; builds still pass without it.
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  widenClientFileUpload: true,
  // Browser reports go through our own domain: no CSP change, and ad blockers don't drop them.
  tunnelRoute: "/monitoring",
  silent: !process.env.CI,
  telemetry: false,
});
