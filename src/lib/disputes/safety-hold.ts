import type { createAdminClient } from "@/lib/supabase/admin"

import type { BookingContext } from "./classifier"
import { executeResolution } from "./executor"
import { classificationFromDecisionRow, type DecisionLike } from "./from-decision"

type AdminClient = ReturnType<typeof createAdminClient>

/**
 * Issues safety refunds whose review hold has ended. A ticket leaves the queue as soon
 * as a person approves, overrides or rejects it (its status is no longer pending_human),
 * so only tickets nobody acted on are refunded here.
 */
export async function releaseExpiredSafetyHolds(
  supabase: AdminClient,
  now: Date = new Date()
): Promise<{ released: number; errors: number }> {
  const result = { released: 0, errors: 0 }
  const { data: held } = await supabase
    .from("support_requests")
    .select("id, ticket_number, name, email, user_id, booking_id, refund_hold_until")
    .eq("status", "pending_human")
    .not("refund_hold_until", "is", null)
    .lte("refund_hold_until", now.toISOString())
    .limit(20)

  for (const ticket of held ?? []) {
    try {
      // Clear the hold first so a failed refund isn't retried on every run; it stays
      // in pending_human for a person to handle.
      const { data: claimed } = await supabase
        .from("support_requests")
        .update({ refund_hold_until: null })
        .eq("id", ticket.id)
        .eq("status", "pending_human")
        .not("refund_hold_until", "is", null)
        .select("id")
        .maybeSingle()
      if (!claimed?.id) continue

      const { data: decisions } = await supabase
        .from("dispute_decisions")
        .select("*")
        .eq("support_request_id", ticket.id)
        .order("created_at", { ascending: false })
        .limit(1)
      const latest = decisions?.[0] as Record<string, unknown> | undefined
      if (!latest || latest.recommended_action !== "full_refund" || latest.action_executed === true) continue

      const name = typeof ticket.name === "string" ? ticket.name : "there"
      const ticketNumber = typeof ticket.ticket_number === "string" ? ticket.ticket_number : String(ticket.id)
      const bookingId = (ticket.booking_id as string | null) ?? (latest.booking_id as string | null) ?? null

      let totalCharged = Number(latest.total_charged ?? 0)
      let guestId = typeof ticket.user_id === "string" ? ticket.user_id : null
      if (bookingId) {
        const { data: booking } = await supabase
          .from("bookings")
          .select("total_charged, guest_id")
          .eq("id", bookingId)
          .maybeSingle()
        if (booking?.total_charged != null) totalCharged = Number(booking.total_charged)
        if (typeof booking?.guest_id === "string") guestId = booking.guest_id
      }

      const classification = classificationFromDecisionRow(latest as DecisionLike, { name })
      const bookingContext: BookingContext = {
        booking_id: bookingId,
        guest_id: guestId,
        booking_status: (latest.booking_status as string | null) ?? null,
        total_charged: totalCharged,
        session_date: (latest.session_date as string | null) ?? null,
        start_time: null,
        hours_until_session: latest.hours_until_session != null ? Number(latest.hours_until_session) : null,
        cancellation_policy: (latest.cancellation_policy as string | null) ?? null,
        guest_dispute_count: 0,
        host_dispute_count: 0,
        host_cancellation_count: 0,
        has_safety_mention: true,
      }

      const execution = await executeResolution(
        ticket.id,
        ticketNumber,
        bookingContext,
        classification,
        typeof ticket.email === "string" ? ticket.email : "",
        name,
        { bypassAutoGate: true }
      )
      await supabase
        .from("dispute_decisions")
        .update({
          action_taken: execution.action_taken,
          action_executed: execution.action_executed,
          execution_error: execution.execution_error,
          stripe_refund_id: execution.stripe_refund_id,
        })
        .eq("id", latest.id as string)

      if (execution.action_executed) result.released++
      else result.errors++
    } catch (err) {
      result.errors++
      console.error("[safety-hold] release failed", ticket.id, err)
    }
  }
  return result
}
