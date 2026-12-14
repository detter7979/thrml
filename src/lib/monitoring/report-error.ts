import * as Sentry from "@sentry/nextjs"

/** Areas that touch money or guest access. Alert rules in Sentry can filter on the `area` tag. */
export type CriticalArea = "checkout" | "stripe-webhook" | "payouts" | "reminders" | "access-codes" | "admin-test"

/**
 * Report a handled error to Sentry. Use where a route catches an error and returns 500,
 * since those never reach Next's automatic error capture.
 * `context` should hold ids only (booking, listing), never contact details or codes.
 */
export function reportError(error: unknown, area: CriticalArea, context?: Record<string, string | number | null | undefined>) {
  Sentry.withScope((scope) => {
    scope.setTag("area", area)
    scope.setTag("critical", "true")
    if (context) scope.setContext("details", context)
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)))
  })
}
