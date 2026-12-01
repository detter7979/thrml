import { NextRequest, NextResponse } from "next/server"

import { expireRescheduleRequests } from "@/lib/bookings/reschedule-requests"
import { stripe } from "@/lib/stripe"
import { createAdminClient } from "@/lib/supabase/admin"

/** An unpaid checkout older than this is treated as abandoned. */
const ABANDONED_CHECKOUT_MS = 60 * 60 * 1000

/** PaymentIntent states where the guest's money already moved or is held: never cancel these. */
const PAID_OR_HELD = new Set(["succeeded", "requires_capture", "processing"])

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const supplied =
    req.headers.get("cron_secret") ??
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace("Bearer ", "")

  if (!secret || supplied !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = createAdminClient()
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString()

  const { data, error } = await supabase
    .from("booked_slots")
    .update({ status: "expired" })
    .eq("status", "pending_payment")
    .lt("created_at", cutoff)
    .select("id")

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // Abandoned checkouts: the booking row is created before the card form, so a guest who closes
  // the tab leaves a "pending" booking that showed in their Upcoming list forever. Cancel those
  // once Stripe confirms no payment went through, and cancel the PaymentIntent so a late attempt
  // can't charge for a slot that's been released.
  const abandonedCutoff = new Date(Date.now() - ABANDONED_CHECKOUT_MS).toISOString()
  const { data: stale } = await supabase
    .from("bookings")
    .select("id, stripe_payment_intent_id")
    .eq("status", "pending")
    .lt("created_at", abandonedCutoff)
    .limit(100)

  let cancelledBookings = 0
  const skipped: Array<{ bookingId: string; reason: string }> = []
  for (const booking of stale ?? []) {
    const intentId = typeof booking.stripe_payment_intent_id === "string" ? booking.stripe_payment_intent_id : null
    if (intentId) {
      try {
        const intent = await stripe.paymentIntents.retrieve(intentId)
        if (PAID_OR_HELD.has(intent.status)) {
          // Paid but never confirmed here means a missed webhook. Leave it for a person to look at.
          skipped.push({ bookingId: booking.id as string, reason: `payment_${intent.status}` })
          continue
        }
        if (intent.status !== "canceled") {
          await stripe.paymentIntents.cancel(intentId, { cancellation_reason: "abandoned" })
        }
      } catch (stripeError) {
        skipped.push({
          bookingId: booking.id as string,
          reason: stripeError instanceof Error ? stripeError.message : "stripe_error",
        })
        continue
      }
    }

    const { error: cancelError } = await supabase
      .from("bookings")
      .update({
        status: "cancelled",
        cancelled_by: "expired",
        cancelled_at: new Date().toISOString(),
        cancellation_reason: "Payment was not completed",
        payout_status: "not_applicable",
      })
      .eq("id", booking.id)
      .eq("status", "pending")
    if (cancelError) {
      skipped.push({ bookingId: booking.id as string, reason: cancelError.message })
      continue
    }
    await supabase.from("booked_slots").delete().eq("booking_id", booking.id)
    cancelledBookings += 1
  }

  // Reschedule requests the host never answered: release the held time, tell the guest.
  const rescheduleRequests = await expireRescheduleRequests(supabase)

  if (skipped.length) {
    console.warn("[cron/expire-booked-slots] Unpaid bookings left as pending", skipped)
  }

  return NextResponse.json({
    expired: Array.isArray(data) ? data.length : 0,
    cancelledBookings,
    expiredRescheduleRequests: rescheduleRequests.expired,
    skipped,
    cutoff,
  })
}
