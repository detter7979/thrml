import { describe, expect, it } from "vitest"

import {
  computeHostPayoutCents,
  payoutEligibleAt,
  payoutHoldReason,
  type PayoutBooking,
  type PayoutHoldCheck,
} from "@/lib/payouts/host-payouts"

function booking(overrides: Partial<PayoutBooking> = {}): PayoutBooking {
  return {
    id: "b1",
    guest_id: "g1",
    host_id: "h1",
    status: "completed",
    cancelled_by: null,
    session_date: "2026-12-10",
    start_time: "18:00:00",
    end_time: "19:00:00",
    duration_hours: 1,
    host_payout: 56,
    total_charged: 73.5,
    service_fee: 3.5,
    refund_amount: null,
    refunded_amount: null,
    stripe_payment_intent_id: "pi_1",
    stripe_transfer_id: null,
    payout_status: "pending",
    payout_eligible_at: null,
    payout_hold_reason: null,
    ...overrides,
  }
}

function checks(overrides: Partial<PayoutHoldCheck> = {}): PayoutHoldCheck {
  return {
    openSupportBookingIds: new Set(),
    openIncidentBookingIds: new Set(),
    hostsById: new Map([["h1", { stripe_account_id: "acct_123", stripe_payouts_enabled: true, is_banned: false }]]),
    ...overrides,
  }
}

describe("computeHostPayoutCents", () => {
  it("pays the full host payout for a completed session", () => {
    expect(computeHostPayoutCents(booking())).toBe(5600)
  })
  it("pays nothing when the host cancelled", () => {
    expect(computeHostPayoutCents(booking({ status: "cancelled", cancelled_by: "host" }))).toBe(0)
  })
  it("pays nothing after a full refund of the booking amount", () => {
    expect(computeHostPayoutCents(booking({ status: "cancelled", cancelled_by: "guest", refund_amount: 70 }))).toBe(0)
  })
  it("pays half after a 50% late-cancellation refund", () => {
    expect(computeHostPayoutCents(booking({ status: "cancelled", cancelled_by: "guest", refund_amount: 35 }))).toBe(2800)
  })
  it("pays nothing on a self booking or a declined request", () => {
    expect(computeHostPayoutCents(booking({ guest_id: "h1" }))).toBe(0)
    expect(computeHostPayoutCents(booking({ status: "declined" }))).toBe(0)
  })
})

describe("payoutEligibleAt", () => {
  it("is 24 hours after the session ends (Seattle time)", () => {
    // 19:00 PST on Dec 10 = 03:00 UTC Dec 11, plus 24h.
    expect(payoutEligibleAt(booking())?.toISOString()).toBe("2026-12-12T03:00:00.000Z")
  })
})

describe("payoutHoldReason", () => {
  it("is null when nothing blocks the payout", () => {
    expect(payoutHoldReason(booking(), checks())).toBeNull()
  })
  it("holds while a support ticket or incident is open", () => {
    expect(payoutHoldReason(booking(), checks({ openSupportBookingIds: new Set(["b1"]) }))).toBe("open_support_request")
    expect(payoutHoldReason(booking(), checks({ openIncidentBookingIds: new Set(["b1"]) }))).toBe("open_incident_report")
  })
  it("holds for a banned host or one without payouts", () => {
    expect(
      payoutHoldReason(booking(), checks({ hostsById: new Map([["h1", { stripe_account_id: "acct_1", stripe_payouts_enabled: true, is_banned: true }]]) }))
    ).toBe("host_banned")
    expect(
      payoutHoldReason(booking(), checks({ hostsById: new Map([["h1", { stripe_account_id: null, stripe_payouts_enabled: false, is_banned: false }]]) }))
    ).toBe("host_payouts_not_set_up")
  })
  it("keeps an admin hold until an admin releases it", () => {
    expect(payoutHoldReason(booking({ payout_hold_reason: "admin_hold" }), checks())).toBe("admin_hold")
  })
})
