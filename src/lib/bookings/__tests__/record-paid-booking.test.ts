import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ capture: vi.fn(), referral: vi.fn(), ga4: vi.fn() }))
vi.mock("@/lib/finance/booking-refund", () => ({ recordBookingCapture: mocks.capture }))
vi.mock("@/lib/referral", () => ({ processReferralConversion: mocks.referral }))
vi.mock("@/lib/analytics/measurement-protocol", () => ({ sendGA4Event: mocks.ga4 }))

import { recordPaidBooking } from "@/lib/bookings/record-paid-booking"

const booking = {
  id: "b1",
  guest_id: "guest",
  host_id: "host",
  listing_id: "l1",
  total_charged: 26.75,
  host_payout: 28,
  user_credit_applied_cents: 1000,
}

function fakeAdmin(rpc = vi.fn(async () => ({ data: { ok: true }, error: null }))) {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { title: "Sauna" } }) }
  return { admin: { rpc, from: () => query } as unknown as SupabaseClient, rpc }
}

describe("recordPaidBooking", () => {
  beforeEach(() => vi.clearAllMocks())

  it("writes the ledger, starts the founding window and spends the guest's credit", async () => {
    const { admin, rpc } = fakeAdmin()
    await recordPaidBooking(admin, booking, { source: "host_approval", paymentIntentId: "pi_1" })
    expect(mocks.capture).toHaveBeenCalledWith(
      admin,
      expect.objectContaining({ totalChargedCents: 2675, promoCreditsCents: 1000, stripePaymentIntentId: "pi_1" })
    )
    expect(rpc).toHaveBeenCalledWith("start_founding_fee_window", { p_host: "host" })
    expect(rpc).toHaveBeenCalledWith("apply_credits_to_booking", {
      p_user_id: "guest",
      p_amount_cents: 1000,
      p_booking_id: "b1",
    })
  })

  it("carries on when one step fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    mocks.capture.mockRejectedValueOnce(new Error("ledger down"))
    const { admin, rpc } = fakeAdmin()
    await expect(recordPaidBooking(admin, booking, { source: "x", paymentIntentId: null })).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledTimes(2)
    quiet.mockRestore()
  })
})
