import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }))

import { formatBookingTime, formatTimeSpan } from "@/lib/emails/send"

describe("email time formatting", () => {
  it("shows session wall-clock times without a timezone label, whatever the server zone", () => {
    expect(formatBookingTime("2027-01-16T18:00:00", "2027-01-16T19:30:00")).toBe(
      "Saturday, January 16, 2027 · 6:00 to 7:30 PM"
    )
  })

  it("keeps both periods when a session crosses noon", () => {
    expect(
      formatTimeSpan(new Date(Date.UTC(2027, 0, 16, 11, 0)), new Date(Date.UTC(2027, 0, 16, 12, 30)))
    ).toBe("11:00 AM to 12:30 PM")
  })

  it("returns Time TBD for unparseable input", () => {
    expect(formatBookingTime("nope", "2027-01-16T19:30:00")).toBe("Time TBD")
  })
})
