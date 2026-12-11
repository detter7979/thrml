import { describe, expect, it, vi } from "vitest"

vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }))

import { applySafetyOverride, type BookingContext } from "@/lib/disputes/classifier"

const base: BookingContext = {
  booking_id: "b1",
  guest_id: "g1",
  booking_status: "completed",
  total_charged: 73.5,
  session_date: "2026-12-10",
  start_time: "18:00:00",
  hours_until_session: -2,
  cancellation_policy: "moderate",
  guest_dispute_count: 0,
  host_dispute_count: 0,
  host_cancellation_count: 0,
  has_safety_mention: true,
}

const parsed = {
  dispute_category: "general_help" as const,
  confidence: "medium" as const,
  classification_reasoning: "",
  recommended_action: "flag_for_human" as const,
  refund_pct: 0,
  host_penalty_pct: 0,
  requires_human_review: true,
  human_review_reason: null,
  suggested_reply: "",
}

describe("applySafetyOverride", () => {
  it("recommends a full refund for a guest's first safety report, held for review first", () => {
    const r = applySafetyOverride({ ...base, guest_prior_safety_claims: 0 }, parsed, "Sam Lee")
    expect(r.recommended_action).toBe("full_refund")
    expect(r.refund_pct).toBe(100)
    // Held: a person can review before the cron issues it after SAFETY_REFUND_HOLD_HOURS.
    expect(r.requires_human_review).toBe(true)
    expect(r.human_review_reason).toMatch(/24 hours/)
    expect(r.suggested_reply).not.toMatch(/processed a full refund/i)
  })

  it("sends a repeat safety report to a person without refunding", () => {
    const r = applySafetyOverride({ ...base, guest_prior_safety_claims: 1 }, parsed, "Sam Lee")
    expect(r.dispute_category).toBe("safety_injury")
    expect(r.recommended_action).toBe("flag_for_human")
    expect(r.refund_pct).toBe(0)
    expect(r.requires_human_review).toBe(true)
    expect(r.suggested_reply).toContain("911")
  })

  it("leaves tickets without safety language alone", () => {
    expect(applySafetyOverride({ ...base, has_safety_mention: false }, parsed, "Sam")).toBe(parsed)
  })
})
