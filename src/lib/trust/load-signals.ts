import type { SupabaseClient } from "@supabase/supabase-js"

import { sessionInstant } from "@/lib/session-time"
import { assessRisk, FLAG_WINDOW_DAYS, type RiskInput, type RiskReport, type RiskSummary } from "@/lib/trust/risk"

const HOST_FAULT_DISPUTES = ["access_failure", "space_not_as_described", "host_no_show"]

export type TrustUser = {
  id: string
  full_name: string | null
  is_banned: boolean
  trust_reviewed_at: string | null
  trust_review_note: string | null
  summary: RiskSummary
}

function emptyInput(trustReviewedAt: string | null): RiskInput {
  return {
    reports: [],
    guestRatings: [],
    hostRatings: [],
    lateHostCancellations: [],
    hostFaultRefunds: [],
    contentReports: [],
    trustReviewedAt,
  }
}

/** Gather every signal from the last FLAG_WINDOW_DAYS and score each user who has any. */
export async function loadTrustUsers(admin: SupabaseClient): Promise<TrustUser[]> {
  const since = new Date(Date.now() - FLAG_WINDOW_DAYS * 86_400_000).toISOString()

  const [reportsRes, guestReviewsRes, reviewsRes, cancelsRes, disputesRes, contentRes] = await Promise.all([
    admin.from("booking_reports").select("subject_user_id, reporter_id, kind, status, created_at").gte("created_at", since),
    admin.from("guest_reviews").select("guest_id, rating_overall, created_at").gte("created_at", since),
    admin.from("reviews").select("host_id, rating_overall, created_at").gte("created_at", since),
    admin
      .from("bookings")
      .select("host_id, session_date, start_time, cancelled_at")
      .eq("status", "cancelled")
      .eq("cancelled_by", "host")
      .gte("cancelled_at", since),
    admin
      .from("support_requests")
      .select("booking_id, dispute_type, created_at")
      .in("dispute_type", HOST_FAULT_DISPUTES)
      .gte("created_at", since),
    admin
      .from("content_reports")
      .select("reported_user_id, reporter_id, status, created_at")
      .neq("status", "dismissed")
      .gte("created_at", since),
  ])

  const inputs = new Map<string, RiskInput>()
  const get = (id: string | null | undefined) => {
    if (!id) return null
    if (!inputs.has(id)) inputs.set(id, emptyInput(null))
    return inputs.get(id)!
  }

  for (const r of reportsRes.data ?? []) {
    get(r.subject_user_id as string)?.reports.push(r as unknown as RiskReport)
  }
  for (const r of guestReviewsRes.data ?? []) {
    get(r.guest_id as string)?.guestRatings.push({ rating: Number(r.rating_overall), created_at: r.created_at as string })
  }
  for (const r of reviewsRes.data ?? []) {
    get(r.host_id as string)?.hostRatings.push({ rating: Number(r.rating_overall), created_at: r.created_at as string })
  }
  for (const b of cancelsRes.data ?? []) {
    const start = sessionInstant(b.session_date, b.start_time)
    const cancelledAt = b.cancelled_at ? new Date(b.cancelled_at as string) : null
    if (start && cancelledAt && start.getTime() - cancelledAt.getTime() < 48 * 3_600_000) {
      get(b.host_id as string)?.lateHostCancellations.push({ created_at: b.cancelled_at as string })
    }
  }

  const disputeBookingIds = (disputesRes.data ?? []).map((d) => d.booking_id).filter(Boolean) as string[]
  if (disputeBookingIds.length) {
    const { data: refunded } = await admin
      .from("bookings")
      .select("id, host_id, refunded_amount, refund_amount")
      .in("id", disputeBookingIds)
    const hostByRefundedBooking = new Map(
      (refunded ?? [])
        .filter((b) => Number(b.refunded_amount ?? 0) > 0 || Number(b.refund_amount ?? 0) > 0)
        .map((b) => [b.id as string, b.host_id as string])
    )
    for (const d of disputesRes.data ?? []) {
      const hostId = hostByRefundedBooking.get(d.booking_id as string)
      if (hostId) get(hostId)?.hostFaultRefunds.push({ created_at: d.created_at as string })
    }
  }

  for (const c of contentRes.data ?? []) {
    get(c.reported_user_id as string)?.contentReports.push({
      reporter_id: c.reporter_id as string,
      created_at: c.created_at as string,
    })
  }

  const ids = [...inputs.keys()]
  if (!ids.length) return []

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, is_banned, trust_reviewed_at, trust_review_note")
    .in("id", ids)

  return (profiles ?? []).map((p) => {
    const input = inputs.get(p.id as string)!
    input.trustReviewedAt = (p.trust_reviewed_at as string | null) ?? null
    return {
      id: p.id as string,
      full_name: (p.full_name as string | null) ?? null,
      is_banned: p.is_banned === true,
      trust_reviewed_at: (p.trust_reviewed_at as string | null) ?? null,
      trust_review_note: (p.trust_review_note as string | null) ?? null,
      summary: assessRisk(input),
    }
  })
}
