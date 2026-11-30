import { describe, expect, it } from "vitest"

import { assessRisk, type RiskInput } from "@/lib/trust/risk"

const NOW = new Date("2026-12-01T00:00:00Z")
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString()

function input(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    reports: [],
    guestRatings: [],
    hostRatings: [],
    lateHostCancellations: [],
    hostFaultRefunds: [],
    contentReports: [],
    trustReviewedAt: null,
    now: NOW,
    ...overrides,
  }
}

describe("assessRisk", () => {
  it("does not flag on open reports from a single person", () => {
    const r = assessRisk(input({
      reports: [
        { reporter_id: "h1", kind: "damage", status: "open", created_at: day(3) },
        { reporter_id: "h1", kind: "overstay", status: "open", created_at: day(2) },
      ],
    }))
    expect(r.flagged).toBe(false)
    expect(r.openReports).toBe(2)
  })

  it("flags reports from two different people", () => {
    const r = assessRisk(input({
      reports: [
        { reporter_id: "h1", kind: "overstay", status: "open", created_at: day(30) },
        { reporter_id: "h2", kind: "extra_guests", status: "open", created_at: day(5) },
      ],
    }))
    expect(r.flagged).toBe(true)
  })

  it("flags one upheld serious report, and two upheld strikes", () => {
    expect(assessRisk(input({ reports: [{ reporter_id: "h1", kind: "damage", status: "upheld", created_at: day(5) }] })).flagged).toBe(true)
    expect(assessRisk(input({ reports: [{ reporter_id: "h1", kind: "overstay", status: "upheld", created_at: day(5) }] })).flagged).toBe(false)
    const two = assessRisk(input({
      reports: [
        { reporter_id: "h1", kind: "overstay", status: "upheld", created_at: day(5) },
        { reporter_id: "h1", kind: "no_show", status: "upheld", created_at: day(50) },
      ],
    }))
    expect(two.flagged).toBe(true)
    expect(two.strikes).toBe(2)
  })

  it("ignores dismissed reports", () => {
    const r = assessRisk(input({
      reports: [
        { reporter_id: "h1", kind: "damage", status: "dismissed", created_at: day(5) },
        { reporter_id: "h2", kind: "damage", status: "dismissed", created_at: day(6) },
      ],
    }))
    expect(r.flagged).toBe(false)
  })

  it("flags a low guest rating only with 2+ reviews", () => {
    expect(assessRisk(input({ guestRatings: [{ rating: 1, created_at: day(3) }] })).flagged).toBe(false)
    expect(assessRisk(input({ guestRatings: [{ rating: 2, created_at: day(3) }, { rating: 3, created_at: day(9) }] })).flagged).toBe(true)
  })

  it("only counts evidence newer than the last admin review", () => {
    const r = assessRisk(input({
      trustReviewedAt: day(10),
      reports: [
        { reporter_id: "h1", kind: "overstay", status: "open", created_at: day(30) },
        { reporter_id: "h2", kind: "extra_guests", status: "open", created_at: day(20) },
      ],
    }))
    expect(r.flagged).toBe(false)
  })

  it("flags hosts with repeated late cancellations", () => {
    expect(assessRisk(input({ lateHostCancellations: [{ created_at: day(3) }, { created_at: day(40) }] })).flagged).toBe(true)
  })
})
