import type { ErrorEvent } from "@sentry/nextjs"

/**
 * Shared Sentry settings for server, edge and browser.
 * Nothing is sent unless a DSN is configured, so this is a no-op until
 * NEXT_PUBLIC_SENTRY_DSN (or SENTRY_DSN on the server) is set in Vercel.
 */
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN || undefined

export const SENTRY_ENVIRONMENT =
  process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV || "development"

/** Keys whose values never leave the app: contact details, door codes, payment and auth data. */
const SENSITIVE_KEY =
  /(email|phone|address|password|passcode|secret|token|authorization|cookie|access_?code|door_?code|lock_?code|code_template|card|cvc|iban|routing|account_number|ssn|tax_id|exact_lat|exact_lng|emergency)/i

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

function scrubString(value: string): string {
  return value.replace(EMAIL_PATTERN, "[email]")
}

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value
  if (typeof value === "string") return scrubString(value)
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1))
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? "[redacted]" : scrub(inner, depth + 1)
    }
    return out
  }
  return value
}

/** Strip personal data before an event is sent. Keeps only the user id. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined
  if (event.request) {
    delete event.request.cookies
    delete event.request.data
    if (event.request.headers) event.request.headers = scrub(event.request.headers) as Record<string, string>
    if (typeof event.request.query_string === "string") delete event.request.query_string
  }
  if (event.extra) event.extra = scrub(event.extra) as Record<string, unknown>
  if (event.contexts) event.contexts = scrub(event.contexts) as ErrorEvent["contexts"]
  if (event.message) event.message = scrubString(event.message)
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubString(ex.value)
  }
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = scrubString(crumb.message)
    if (crumb.data) crumb.data = scrub(crumb.data) as Record<string, unknown>
  }
  return event
}

export const sharedSentryOptions = {
  dsn: SENTRY_DSN,
  enabled: Boolean(SENTRY_DSN),
  environment: SENTRY_ENVIRONMENT,
  sendDefaultPii: false,
  // Errors only for now; performance tracing can be turned up later.
  tracesSampleRate: 0,
  beforeSend: scrubEvent,
}
