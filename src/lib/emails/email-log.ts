import { createAdminClient } from "@/lib/supabase/admin"

export async function emailAlreadySent(
  userId: string,
  emailType: string,
  referenceId: string = userId
): Promise<boolean> {
  const admin = createAdminClient()
  const { data } = await admin
    .from("email_log")
    .select("id")
    .eq("user_id", userId)
    .eq("email_type", emailType)
    .eq("reference_id", referenceId)
    .maybeSingle()
  return Boolean(data)
}

export async function logEmailSent(
  userId: string,
  emailType: string,
  referenceId: string = userId
): Promise<void> {
  const admin = createAdminClient()
  await admin.from("email_log").upsert(
    { user_id: userId, email_type: emailType, reference_id: referenceId },
    { onConflict: "user_id,email_type,reference_id" }
  )
}

/** One automated nudge per person per day, across every scheduled job. */
export const NUDGE_GAP_HOURS = 20

/**
 * True when this person already got a logged email (lifecycle, reminder, follow-up) in the last
 * NUDGE_GAP_HOURS. Scheduled jobs check this so someone never gets two or three automated emails
 * on the same morning; the skipped one goes out on a later run. Transactional emails (bookings,
 * support replies) aren't logged here and aren't affected.
 */
export async function nudgedRecently(userId: string, hours: number = NUDGE_GAP_HOURS): Promise<boolean> {
  const admin = createAdminClient()
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
  const { data } = await admin
    .from("email_log")
    .select("id")
    .eq("user_id", userId)
    .gte("sent_at", since)
    .limit(1)
  return Boolean(data && data.length > 0)
}
