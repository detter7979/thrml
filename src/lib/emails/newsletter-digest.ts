import type { SupabaseClient } from "@supabase/supabase-js"

/** Minimum days between weekly listing digest sends to the same subscriber. */
export const WEEKLY_DIGEST_COOLDOWN_DAYS = 7

export function weeklyDigestCooldownMs(): number {
  return WEEKLY_DIGEST_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
}

export function isWeeklyDigestDue(
  lastSentAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!lastSentAt) return true
  const last = new Date(lastSentAt).getTime()
  if (!Number.isFinite(last)) return true
  return nowMs - last >= weeklyDigestCooldownMs()
}

/** A retargeting email is skipped if a digest went out (or goes out today) within this window. */
export const DIGEST_RETARGET_GAP_MS = 2 * 24 * 60 * 60 * 1000

/**
 * Subscribers who just got the weekly digest, or are due one in this run. Retargeting emails skip
 * only these people, so newsletter subscribers still get the day-3 / day-7 nudges, just not on the
 * same day as a digest.
 */
export function emailsWithRecentOrDueDigest(
  rows: Array<{ email: unknown; last_weekly_digest_sent_at?: unknown }>,
  nowMs: number = Date.now()
): Set<string> {
  const out = new Set<string>()
  for (const row of rows) {
    if (typeof row.email !== "string" || !row.email.trim()) continue
    const last = typeof row.last_weekly_digest_sent_at === "string" ? row.last_weekly_digest_sent_at : null
    const lastMs = last ? new Date(last).getTime() : NaN
    const recent = Number.isFinite(lastMs) && nowMs - lastMs < DIGEST_RETARGET_GAP_MS
    if (recent || isWeeklyDigestDue(last, nowMs)) out.add(row.email.trim().toLowerCase())
  }
  return out
}

export async function loadRecentDigestEmails(admin: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await admin
    .from("newsletter_subscribers")
    .select("email, last_weekly_digest_sent_at")
    .eq("is_active", true)
  if (error) {
    console.error("[newsletter-digest] subscriber digest load failed", error.message)
    return new Set()
  }
  return emailsWithRecentOrDueDigest(data ?? [])
}

export async function loadActiveNewsletterEmails(admin: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await admin.from("newsletter_subscribers").select("email").eq("is_active", true)

  if (error) {
    console.error("[newsletter-digest] subscriber email load failed", error.message)
    return new Set()
  }

  return new Set(
    (data ?? [])
      .map((row) => (typeof row.email === "string" ? row.email.trim().toLowerCase() : ""))
      .filter(Boolean)
  )
}
