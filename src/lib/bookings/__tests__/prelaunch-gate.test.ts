import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { prelaunchBookingBlock } from "@/lib/bookings/prelaunch-gate"

const before = new Date("2027-01-10T12:00:00-08:00")
const launchDay = new Date("2027-01-14T00:00:01-08:00")

describe("prelaunchBookingBlock", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x")
    vi.stubEnv("GUEST_BOOKINGS_OPEN", "")
    vi.stubEnv("PRELAUNCH_BOOKING_EMAILS", "tester@example.com, Other@Example.com")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("blocks the public in live mode before launch", () => {
    expect(prelaunchBookingBlock("stranger@example.com", before)).toContain("Bookings open January 14")
    expect(prelaunchBookingBlock(null, before)).not.toBeNull()
  })

  it("lets listed testers through, whatever the capitals", () => {
    expect(prelaunchBookingBlock("Tester@example.com", before)).toBeNull()
    expect(prelaunchBookingBlock("other@example.com", before)).toBeNull()
  })

  it("never blocks test mode", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x")
    expect(prelaunchBookingBlock("stranger@example.com", before)).toBeNull()
  })

  it("opens on launch day, or early with the switch", () => {
    expect(prelaunchBookingBlock("stranger@example.com", launchDay)).toBeNull()
    vi.stubEnv("GUEST_BOOKINGS_OPEN", "true")
    expect(prelaunchBookingBlock("stranger@example.com", before)).toBeNull()
  })
})
