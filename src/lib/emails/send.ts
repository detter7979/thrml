import { Resend } from "resend"

import {
  NOTIFICATION_PREFERENCE_DEFAULTS,
  type NotificationPreferenceKey,
  normalizeNotificationPreferences,
} from "@/lib/notification-preferences"
import { createAdminClient } from "@/lib/supabase/admin"

/** Verified on Resend; used for all transactional sends unless RESEND_FROM_EMAIL overrides. */
export const THRML_TRANSACTIONAL_FROM = "Thrml <notifications@usethrml.com>"

/** Replies go to Zoho (hello@); override with RESEND_REPLY_TO. Pass `replyTo: null` to omit. */
export const THRML_REPLY_TO = "Thrml <hello@usethrml.com>"

export function resolveResendFrom(): string {
  const override = process.env.RESEND_FROM_EMAIL?.trim()
  return override && override.length > 0 ? override : THRML_TRANSACTIONAL_FROM
}

export function resolveResendReplyTo(): string | undefined {
  const override = process.env.RESEND_REPLY_TO?.trim()
  if (override === "__none__") return undefined
  if (override && override.length > 0) return override
  return THRML_REPLY_TO
}

export type SendEmailParams = {
  to: string
  from?: string
  /** Defaults to hello@ (Zoho). Set `null` to skip Reply-To. */
  replyTo?: string | null
  subject: string
  html: string
  text: string
  userId?: string | null
  preferenceKey?: NotificationPreferenceKey
}

export type SendEmailResult = { sent: boolean; error?: string }

/**
 * "Saturday, January 16, 2027 · 6:00 to 7:30 PM" from a session's local date and times
 * ("2027-01-16T18:00:00"). Session times are Seattle wall-clock times, so they're formatted as
 * written; the server's own timezone (UTC on Vercel) must not shift them or label them.
 */
export function formatBookingTime(startTime: string, endTime: string): string {
  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
    if (!match) return null
    const [, y, mo, d, h, mi] = match.map(Number)
    return new Date(Date.UTC(y, mo - 1, d, h, mi))
  }
  const start = parse(startTime)
  const end = parse(endTime)
  if (!start || !end) return "Time TBD"

  const dateStr = start.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
  return `${dateStr} · ${formatTimeSpan(start, end)}`
}

/** "6:00 to 7:30 PM", or "11:00 AM to 12:30 PM" when the span crosses noon. Dates built in UTC. */
export function formatTimeSpan(start: Date, end: Date): string {
  const parts = (d: Date) => {
    const text = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
    const [time, period] = text.split(" ")
    return { time, period }
  }
  const a = parts(start)
  const b = parts(end)
  return a.period === b.period ? `${a.time} to ${b.time} ${b.period}` : `${a.time} ${a.period} to ${b.time} ${b.period}`
}

/** Records the attempt in email_deliveries. Never throws; a failed write only logs. */
async function recordDelivery(
  params: SendEmailParams,
  status: "sent" | "failed" | "skipped",
  extra: { error?: string; resendId?: string | null; replyTo?: string | null } = {}
) {
  try {
    const admin = createAdminClient()
    const { error } = await admin.from("email_deliveries").insert({
      to_email: params.to.slice(0, 320),
      user_id: params.userId ?? null,
      subject: params.subject.slice(0, 300),
      status,
      error: extra.error?.slice(0, 500) ?? null,
      resend_id: extra.resendId ?? null,
      reply_to: extra.replyTo ?? null,
    })
    if (error) console.error("[emails/send] delivery log failed", error.message)
  } catch (error) {
    console.error("[emails/send] delivery log failed", error)
  }
}

export async function sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
  const result = await sendEmailInner(params)
  if (params.to) {
    const status = result.sent ? "sent" : result.error?.startsWith("Preference disabled") ? "skipped" : "failed"
    await recordDelivery(params, status, {
      error: result.sent ? undefined : result.error,
      resendId: result.resendId ?? null,
      replyTo: result.replyTo ?? null,
    })
  }
  return { sent: result.sent, ...(result.error ? { error: result.error } : {}) }
}

async function sendEmailInner(
  params: SendEmailParams
): Promise<SendEmailResult & { resendId?: string | null; replyTo?: string | null }> {
  try {
    if (!params.to) return { sent: false, error: "Missing recipient email" }

    if (params.preferenceKey && params.userId) {
      const admin = createAdminClient()
      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("notification_preferences")
        .eq("id", params.userId)
        .maybeSingle()

      if (profileError) {
        console.error("[emails/send] preference lookup failed", {
          userId: params.userId,
          error: profileError.message,
        })
      }

      const preferences = normalizeNotificationPreferences(profile?.notification_preferences)
      if (!preferences[params.preferenceKey]) {
        return { sent: false, error: `Preference disabled: ${params.preferenceKey}` }
      }
    } else if (params.preferenceKey) {
      const fallback = NOTIFICATION_PREFERENCE_DEFAULTS[params.preferenceKey]
      if (!fallback) {
        return { sent: false, error: `Preference disabled by default: ${params.preferenceKey}` }
      }
    }

    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) {
      console.error("[emails/send] RESEND_API_KEY missing")
      return { sent: false, error: "Missing RESEND_API_KEY" }
    }

    const resend = new Resend(apiKey)
    const from = params.from ?? resolveResendFrom()
    const replyTo =
      params.replyTo === undefined ? resolveResendReplyTo() : params.replyTo === null ? undefined : params.replyTo

    const { data, error } = await resend.emails.send({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    })

    if (error) {
      const message = typeof error.message === "string" ? error.message : "Unknown Resend error"
      console.error("[emails/send] resend failed", {
        to: params.to,
        subject: params.subject,
        error: message,
      })
      return { sent: false, error: message, replyTo: replyTo ?? null }
    }

    return { sent: true, resendId: data?.id ?? null, replyTo: replyTo ?? null }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown email send error"
    console.error("[emails/send] unexpected send error", {
      to: params.to,
      subject: params.subject,
      error: message,
    })
    return { sent: false, error: message }
  }
}
