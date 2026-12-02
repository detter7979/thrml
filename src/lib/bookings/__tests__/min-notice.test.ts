import { describe, expect, it } from "vitest"

import {
  effectiveMinNoticeHours,
  meetsMinNotice,
  minNoticeLabel,
  normalizeMinNoticeHours,
  requestConfirmationDeadline,
} from "@/lib/bookings/min-notice"

// Tue Dec 1 2026, 10:00 AM in Seattle (PST, UTC-8).
const now = new Date("2026-12-01T18:00:00Z")

describe("min notice", () => {
  it("falls back to 4 hours for unknown values", () => {
    expect(normalizeMinNoticeHours(undefined)).toBe(4)
    expect(normalizeMinNoticeHours(7)).toBe(4)
    expect(normalizeMinNoticeHours(24)).toBe(24)
  })

  it("never goes below the 2-hour platform floor", () => {
    expect(effectiveMinNoticeHours(2)).toBe(2)
    expect(effectiveMinNoticeHours(48)).toBe(48)
  })

  it("compares in Seattle time, not the server's", () => {
    expect(meetsMinNotice({ sessionDate: "2026-12-01", startTime: "14:00", minNoticeHours: 4, now })).toBe(true)
    expect(meetsMinNotice({ sessionDate: "2026-12-01", startTime: "13:30", minNoticeHours: 4, now })).toBe(false)
    expect(meetsMinNotice({ sessionDate: "2026-12-01", startTime: "09:00", minNoticeHours: 2, now })).toBe(false)
    expect(meetsMinNotice({ sessionDate: "2026-12-02", startTime: "09:00", minNoticeHours: 24, now })).toBe(false)
    expect(meetsMinNotice({ sessionDate: "2026-12-02", startTime: "10:00", minNoticeHours: 24, now })).toBe(true)
  })

  it("has request-to-book hosts answer an hour before a session sooner than 25 hours away", () => {
    const soon = new Date("2026-12-01T23:00:00Z")
    expect(requestConfirmationDeadline(soon, now).toISOString()).toBe("2026-12-01T22:00:00.000Z")
    const later = new Date("2026-12-05T18:00:00Z")
    expect(requestConfirmationDeadline(later, now).toISOString()).toBe("2026-12-02T18:00:00.000Z")
  })

  it("labels days for 48 hours", () => {
    expect(minNoticeLabel(48)).toBe("2 days")
    expect(minNoticeLabel(4)).toBe("4 hours")
  })
})
