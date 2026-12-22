import type { SupabaseClient } from "@supabase/supabase-js"
import type Stripe from "stripe"

import { sessionInstant } from "@/lib/session-time"

/**
 * Host payouts use separate charges and transfers: the guest pays thrml at checkout, and the
 * host's share is transferred after the session. That gives a window to catch a fake listing,
 * a no-show host or a dispute before money leaves thrml, and lets refunds come out of money
 * thrml still holds.
 */

/** How long after a session ends before the host's payout is released. */
export const PAYOUT_HOLD_HOURS = 24

const HOUR_MS = 60 * 60 * 1000

export const OPEN_SUPPORT_STATUSES = ["open", "in_progress", "pending_agent", "pending_human", "escalated"] as const
export const CLOSED_INCIDENT_STATUSES = ["resolved", "closed", "dismissed"] as const

export type PayoutBooking = {
  id: string
  guest_id: string | null
  host_id: string | null
  status: string | null
  cancelled_by: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  duration_hours: number | string | null
  host_payout: number | string | null
  total_charged: number | string | null
  service_fee: number | string | null
  refund_amount: number | string | null
  refunded_amount: number | string | null
  stripe_payment_intent_id: string | null
  stripe_transfer_id: string | null
  payout_status: string | null
  payout_eligible_at: string | null
  payout_hold_reason: string | null
}

function num(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** When the session actually ends (stored as Seattle wall-clock time). */
export function sessionEndInstant(booking: Pick<PayoutBooking, "session_date" | "start_time" | "end_time" | "duration_hours">) {
  const start = sessionInstant(booking.session_date, booking.start_time)
  const end = sessionInstant(booking.session_date, booking.end_time)
  if (start && end && end.getTime() > start.getTime()) return end
  if (start) return new Date(start.getTime() + Math.max(1, num(booking.duration_hours)) * HOUR_MS)
  return end
}

export function payoutEligibleAt(booking: Parameters<typeof sessionEndInstant>[0]): Date | null {
  const end = sessionEndInstant(booking)
  return end ? new Date(end.getTime() + PAYOUT_HOLD_HOURS * HOUR_MS) : null
}

/**
 * What the host is owed, in cents. The host's share shrinks in proportion to what the guest got
 * back from the booking amount (the service fee is thrml's and is never part of the host share).
 * - Completed session, no refund: the full host payout.
 * - Guest cancelled inside the window with a 50% refund: half the host payout.
 * - Host cancelled, declined, expired, or a full refund: nothing.
 */
export function computeHostPayoutCents(booking: PayoutBooking): number {
  const status = (booking.status ?? "").toLowerCase()
  if (status === "declined" || status === "pending" || status === "pending_host") return 0
  if (status === "cancelled" && booking.cancelled_by !== "guest") return 0
  if (booking.guest_id && booking.guest_id === booking.host_id) return 0

  const hostPayout = num(booking.host_payout)
  if (hostPayout <= 0) return 0

  const refundableBase = Math.max(0, num(booking.total_charged) - num(booking.service_fee))
  const refunded = Math.max(num(booking.refund_amount), num(booking.refunded_amount))
  const keptShare = refundableBase > 0 ? Math.max(0, Math.min(1, 1 - refunded / refundableBase)) : 1

  return Math.max(0, Math.round(hostPayout * keptShare * 100))
}

export type PayoutHoldCheck = {
  openSupportBookingIds: Set<string>
  openIncidentBookingIds: Set<string>
  hostsById: Map<string, { stripe_account_id: string | null; stripe_payouts_enabled: boolean | null; is_banned: boolean | null }>
}

/** Why a payout can't go out yet, or null if it can. Admin holds stay until an admin releases them. */
export function payoutHoldReason(booking: PayoutBooking, checks: PayoutHoldCheck): string | null {
  if (booking.payout_hold_reason === "admin_hold") return "admin_hold"
  if (checks.openSupportBookingIds.has(booking.id)) return "open_support_request"
  if (checks.openIncidentBookingIds.has(booking.id)) return "open_incident_report"
  const host = booking.host_id ? checks.hostsById.get(booking.host_id) : undefined
  if (!host) return "host_not_found"
  if (host.is_banned) return "host_banned"
  if (!host.stripe_account_id || host.stripe_account_id.startsWith("acct_mock_")) return "host_payouts_not_set_up" // TODO(pre-launch): isMockHost bypass - blocks payouts for test accounts. Remove acct_mock_ check when Stripe goes live.
  if (host.stripe_payouts_enabled === false) return "host_payouts_not_set_up"
  return null
}

export type ReleaseSummary = {
  checked: number
  paid: number
  held: number
  notApplicable: number
  failed: number
  notDueYet: number
}

const PAYOUT_SELECT =
  "id, guest_id, host_id, status, cancelled_by, session_date, start_time, end_time, duration_hours, host_payout, total_charged, service_fee, refund_amount, refunded_amount, stripe_payment_intent_id, stripe_transfer_id, payout_status, payout_eligible_at, payout_hold_reason"

/** Run by the daily cron: pays every host whose session ended 24h+ ago and has no open issue. */
export async function releaseDuePayouts(
  admin: SupabaseClient,
  stripe: Stripe,
  now: Date = new Date()
): Promise<ReleaseSummary> {
  const summary: ReleaseSummary = { checked: 0, paid: 0, held: 0, notApplicable: 0, failed: 0, notDueYet: 0 }

  const { data, error } = await admin
    .from("bookings")
    .select(PAYOUT_SELECT)
    .in("payout_status", ["pending", "held", "failed"])
    .not("stripe_payment_intent_id", "is", null)
    .limit(500)
  if (error) throw new Error(`releaseDuePayouts: ${error.message}`)

  const bookings = (data ?? []) as PayoutBooking[]
  if (bookings.length === 0) return summary

  const ids = bookings.map((b) => b.id)
  const hostIds = Array.from(new Set(bookings.map((b) => b.host_id).filter((id): id is string => Boolean(id))))

  const [supportRes, incidentRes, hostsRes] = await Promise.all([
    admin.from("support_requests").select("booking_id").in("booking_id", ids).in("status", [...OPEN_SUPPORT_STATUSES]),
    admin.from("incident_reports").select("booking_id, status").in("booking_id", ids),
    admin.from("profiles").select("id, stripe_account_id, stripe_payouts_enabled, is_banned").in("id", hostIds),
  ])

  const checks: PayoutHoldCheck = {
    openSupportBookingIds: new Set((supportRes.data ?? []).map((r) => r.booking_id as string)),
    openIncidentBookingIds: new Set(
      (incidentRes.data ?? [])
        .filter((r) => !(CLOSED_INCIDENT_STATUSES as readonly string[]).includes(String(r.status ?? "")))
        .map((r) => r.booking_id as string)
    ),
    hostsById: new Map(
      (hostsRes.data ?? []).map((h) => [
        h.id as string,
        {
          stripe_account_id: (h.stripe_account_id as string | null) ?? null,
          stripe_payouts_enabled: (h.stripe_payouts_enabled as boolean | null) ?? null,
          is_banned: (h.is_banned as boolean | null) ?? null,
        },
      ])
    ),
  }

  for (const booking of bookings) {
    summary.checked += 1
    // Always derived from the current session time, so a reschedule moves the payout with it.
    const eligibleAt = payoutEligibleAt(booking)

    if (!eligibleAt) {
      await admin.from("bookings").update({ payout_status: "held", payout_hold_reason: "missing_session_time" }).eq("id", booking.id)
      summary.held += 1
      continue
    }
    if (!booking.payout_eligible_at || new Date(booking.payout_eligible_at).getTime() !== eligibleAt.getTime()) {
      await admin.from("bookings").update({ payout_eligible_at: eligibleAt.toISOString() }).eq("id", booking.id)
    }
    if (eligibleAt.getTime() > now.getTime()) {
      summary.notDueYet += 1
      continue
    }

    const amountCents = computeHostPayoutCents(booking)
    if (amountCents <= 0) {
      await admin
        .from("bookings")
        .update({ payout_status: "not_applicable", payout_amount: 0, payout_hold_reason: null, payout_error: null })
        .eq("id", booking.id)
      summary.notApplicable += 1
      continue
    }

    const holdReason = payoutHoldReason(booking, checks)
    if (holdReason) {
      if (booking.payout_status !== "held" || booking.payout_hold_reason !== holdReason) {
        await admin.from("bookings").update({ payout_status: "held", payout_hold_reason: holdReason }).eq("id", booking.id)
      }
      summary.held += 1
      continue
    }

    try {
      const intent = await stripe.paymentIntents.retrieve(booking.stripe_payment_intent_id as string)
      if (intent.status !== "succeeded") {
        await admin
          .from("bookings")
          .update({ payout_status: "not_applicable", payout_amount: 0, payout_error: `payment ${intent.status}` })
          .eq("id", booking.id)
        summary.notApplicable += 1
        continue
      }
      const chargeId = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id
      const host = checks.hostsById.get(booking.host_id as string)!

      const transfer = await stripe.transfers.create(
        {
          amount: amountCents,
          currency: "usd",
          destination: host.stripe_account_id as string,
          transfer_group: `booking_${booking.id}`,
          ...(chargeId ? { source_transaction: chargeId } : {}),
          metadata: { booking_id: booking.id, host_id: booking.host_id ?? "" },
        },
        { idempotencyKey: `host_payout_${booking.id}` }
      )

      await admin
        .from("bookings")
        .update({
          payout_status: "paid",
          payout_amount: amountCents / 100,
          payout_paid_at: now.toISOString(),
          stripe_transfer_id: transfer.id,
          payout_hold_reason: null,
          payout_error: null,
        })
        .eq("id", booking.id)
      summary.paid += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error("[payouts] transfer failed", { bookingId: booking.id, message })
      await admin.from("bookings").update({ payout_status: "failed", payout_error: message.slice(0, 500) }).eq("id", booking.id)
      summary.failed += 1
    }
  }

  return summary
}

/**
 * If a refund happens after the host was already paid, take back the host's proportional share.
 * Returns the reversed amount in cents (0 if nothing was paid yet or the reversal failed).
 */
export async function reverseHostTransferForRefund(
  admin: SupabaseClient,
  stripe: Stripe,
  booking: Pick<PayoutBooking, "id" | "stripe_transfer_id" | "total_charged" | "service_fee"> & {
    payout_amount?: number | string | null
    payout_reversed_amount?: number | string | null
  },
  refundCents: number
): Promise<number> {
  if (!booking.stripe_transfer_id || refundCents <= 0) return 0
  const paidCents = Math.round(num(booking.payout_amount) * 100)
  const alreadyReversed = Math.round(num(booking.payout_reversed_amount) * 100)
  const remaining = paidCents - alreadyReversed
  if (remaining <= 0) return 0

  const refundableBaseCents = Math.max(1, Math.round((num(booking.total_charged) - num(booking.service_fee)) * 100))
  const share = Math.min(1, refundCents / refundableBaseCents)
  const reverseCents = Math.min(remaining, Math.round(paidCents * share))
  if (reverseCents <= 0) return 0

  try {
    await stripe.transfers.createReversal(booking.stripe_transfer_id, {
      amount: reverseCents,
      metadata: { booking_id: booking.id, reason: "guest_refund" },
    })
    await admin
      .from("bookings")
      .update({ payout_reversed_amount: (alreadyReversed + reverseCents) / 100 })
      .eq("id", booking.id)
    return reverseCents
  } catch (err) {
    console.error("[payouts] transfer reversal failed", {
      bookingId: booking.id,
      message: err instanceof Error ? err.message : String(err),
    })
    return 0
  }
}
