import type { SupabaseClient } from "@supabase/supabase-js"

import { hostShareOfRefundCents } from "@/lib/finance/booking-economics"
import type { BookingEconomicsRow } from "@/lib/finance/types"

/** Statuses worth loading when counting money in. Cancelled ones may or may not have been charged. */
export const MAYBE_PAID_STATUSES = ["confirmed", "completed", "cancelled"] as const

type StatusRow = { id: string; status?: string | null; refunded_amount?: number | string | null }

/**
 * Keeps the bookings a guest was actually charged for. A cancelled booking still counts when it
 * was paid first: its refund is subtracted separately, so leaving the payment out would count the
 * refund but not the money it came from. Cancelled requests that were only ever a card hold are
 * dropped.
 */
export async function keepPaidBookings<T extends StatusRow>(admin: SupabaseClient, rows: T[]): Promise<T[]> {
  const unclear = rows.filter((row) => row.status === "cancelled" && Number(row.refunded_amount ?? 0) <= 0)
  const captured = new Set<string>()
  if (unclear.length) {
    // Cancelled with no refund (e.g. a strict policy): the ledger says whether the card was charged.
    const { data, error } = await admin
      .from("financial_events")
      .select("booking_id")
      .eq("event_type", "booking_capture")
      .in("booking_id", unclear.map((row) => row.id))
    if (error) throw new Error(`financial_events: ${error.message}`)
    for (const event of data ?? []) captured.add(String(event.booking_id))
  }
  return rows.filter((row) => {
    if (row.status === "confirmed" || row.status === "completed") return true
    if (row.status !== "cancelled") return false
    return Number(row.refunded_amount ?? 0) > 0 || captured.has(row.id)
  })
}

export type RefundTotals = {
  /** Everything returned to guests. Matches Stripe. */
  refundedCents: number
  /** The part that came out of host payouts. */
  hostCents: number
  /** The part thrml covered: the only part that lowers thrml's revenue. */
  platformCents: number
  platformCentsByBooking: Map<string, number>
}

/** Refunds issued between two instants, split into the host's part and thrml's part. */
export async function loadRefundTotals(admin: SupabaseClient, from: string, to: string): Promise<RefundTotals> {
  const totals: RefundTotals = {
    refundedCents: 0,
    hostCents: 0,
    platformCents: 0,
    platformCentsByBooking: new Map(),
  }

  const { data: inRange, error } = await admin
    .from("financial_events")
    .select("booking_id, amount_cents")
    .eq("event_type", "refund")
    .gte("occurred_at", from)
    .lte("occurred_at", to)
  if (error) throw new Error(`financial_events: ${error.message}`)
  if (!inRange?.length) return totals

  const refundByBooking = new Map<string, number>()
  for (const event of inRange) {
    const amount = Math.abs(Number(event.amount_cents ?? 0))
    totals.refundedCents += amount
    if (event.booking_id) {
      const id = String(event.booking_id)
      refundByBooking.set(id, (refundByBooking.get(id) ?? 0) + amount)
    } else {
      // The booking was deleted, so the split is unknown. Count it all against thrml.
      totals.platformCents += amount
    }
  }

  const ids = Array.from(refundByBooking.keys())
  if (!ids.length) return totals

  const [bookingsResult, earlierResult] = await Promise.all([
    admin.from("bookings").select("id, total_charged, host_payout, service_fee, guest_fee").in("id", ids),
    admin
      .from("financial_events")
      .select("booking_id, amount_cents")
      .eq("event_type", "refund")
      .in("booking_id", ids)
      .lt("occurred_at", from),
  ])
  if (bookingsResult.error) throw new Error(`bookings: ${bookingsResult.error.message}`)
  if (earlierResult.error) throw new Error(`financial_events: ${earlierResult.error.message}`)

  const bookingById = new Map((bookingsResult.data ?? []).map((row) => [String(row.id), row as BookingEconomicsRow]))
  const earlierByBooking = new Map<string, number>()
  for (const event of earlierResult.data ?? []) {
    const id = String(event.booking_id)
    earlierByBooking.set(id, (earlierByBooking.get(id) ?? 0) + Math.abs(Number(event.amount_cents ?? 0)))
  }

  for (const [id, refund] of refundByBooking) {
    const booking = bookingById.get(id)
    const host = booking ? hostShareOfRefundCents(booking, refund, earlierByBooking.get(id) ?? 0) : 0
    totals.hostCents += host
    totals.platformCents += refund - host
    totals.platformCentsByBooking.set(id, refund - host)
  }
  return totals
}
