import type { SupabaseClient } from "@supabase/supabase-js"

import { sendGA4Event } from "@/lib/analytics/measurement-protocol"
import { recordBookingCapture } from "@/lib/finance/booking-refund"
import { processReferralConversion } from "@/lib/referral"

export type PaidBooking = {
  id: string
  guest_id: string
  host_id: string | null
  listing_id: string | null
  total_charged: number | string | null
  host_payout: number | string | null
  referral_credit_applied_cents?: number | string | null
  user_credit_applied_cents?: number | string | null
}

function cents(dollars: number | string | null | undefined) {
  return Math.round(Number(dollars ?? 0) * 100)
}

/**
 * Everything that happens once, when a booking's payment is captured: the finance ledger entry,
 * the founding host's reduced-fee window, referral conversion, spending the guest's credit and
 * the GA4 purchase.
 *
 * Two routes can confirm a booking: the Stripe webhook (instant book) and the host's approval
 * (request to book). Whichever one moves the status to "confirmed" calls this, so it runs
 * exactly once. Steps are independent; one failing doesn't stop the others. Never throws.
 */
export async function recordPaidBooking(
  admin: SupabaseClient,
  booking: PaidBooking,
  context: { source: string; paymentIntentId: string | null; stripeEventId?: string | null }
): Promise<void> {
  const referralCents = Math.max(0, Number(booking.referral_credit_applied_cents ?? 0))
  const userCreditCents = Math.max(0, Number(booking.user_credit_applied_cents ?? 0))

  const steps: Array<[string, () => Promise<void>]> = [
    [
      "ledger",
      () =>
        recordBookingCapture(admin, {
          bookingId: booking.id,
          guestId: booking.guest_id,
          totalChargedCents: cents(booking.total_charged),
          hostPayoutCents: cents(booking.host_payout),
          promoCreditsCents: referralCents + userCreditCents,
          source: context.source,
          stripeEventId: context.stripeEventId ?? null,
          stripePaymentIntentId: context.paymentIntentId,
        }),
    ],
    ["referral conversion", () => processReferralConversion(booking.guest_id, booking.id)],
    ["purchase analytics", () => sendPurchaseEvent(admin, booking)],
  ]

  // Founding hosts: their reduced-fee window starts at their first paid booking.
  // No-op for regular hosts and once the window has started.
  if (booking.host_id && booking.host_id !== booking.guest_id) {
    steps.push([
      "founding fee window",
      async () => {
        const { error } = await admin.rpc("start_founding_fee_window", { p_host: booking.host_id })
        if (error) throw new Error(error.message)
      },
    ])
  }

  if (referralCents > 0) {
    steps.push([
      "referral credit",
      async () => {
        const { error } = await admin.rpc("increment_referral_credit", {
          p_user_id: booking.guest_id,
          p_amount_cents: -referralCents,
        })
        if (error) throw new Error(error.message)
      },
    ])
  }

  if (userCreditCents > 0) {
    steps.push([
      "account credit",
      async () => {
        const { data, error } = await admin.rpc("apply_credits_to_booking", {
          p_user_id: booking.guest_id,
          p_amount_cents: userCreditCents,
          p_booking_id: booking.id,
        })
        if (error) throw new Error(error.message)
        const result = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; error?: string } | null
        if (result?.ok === false) throw new Error(result.error ?? "spend rejected")
      },
    ])
  }

  await Promise.all(
    steps.map(async ([label, run]) => {
      try {
        await run()
      } catch (err) {
        console.error(`[bookings/paid] ${label} failed`, {
          bookingId: booking.id,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    })
  )
}

/** Server-side GA4 purchase: fires for all guests, including iOS/Safari. */
async function sendPurchaseEvent(admin: SupabaseClient, booking: PaidBooking) {
  const { data: listing } = booking.listing_id
    ? await admin.from("listings").select("title, service_type").eq("id", booking.listing_id).maybeSingle()
    : { data: null }
  const value = Number(booking.total_charged ?? 0)
  await sendGA4Event({
    // guest_id is a stable client_id; the GA4 Measurement Protocol requires one.
    clientId: booking.guest_id,
    events: [
      {
        name: "purchase",
        params: {
          event_id: `purchase_${booking.id}`,
          transaction_id: booking.id,
          value,
          currency: "USD",
          items: [
            {
              item_id: booking.listing_id,
              item_name: (listing?.title as string | null | undefined) ?? "Thrml Session",
              item_category: (listing?.service_type as string | null | undefined) ?? "wellness",
              price: value,
              quantity: 1,
            },
          ],
        },
      },
    ],
  })
}
