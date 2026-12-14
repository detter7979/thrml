import * as Sentry from "@sentry/nextjs"

import { sharedSentryOptions } from "@/lib/monitoring/sentry-options"

Sentry.init({
  ...sharedSentryOptions,
  // Ignore noise from browser extensions and flaky networks.
  ignoreErrors: ["ResizeObserver loop", "Non-Error promise rejection captured", "Load failed", "Failed to fetch"],
  denyUrls: [/extensions\//i, /^chrome:\/\//i, /^chrome-extension:\/\//i, /^moz-extension:\/\//i],
})

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
