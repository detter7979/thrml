import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/stripe", () => ({ stripe: {} }))

import { hostConnectBusinessProfile, hostConnectIndividualPrefill } from "@/lib/stripe-connect"

describe("host Connect prefill", () => {
  it("prefills a business profile so Stripe skips the business details step", () => {
    const profile = hostConnectBusinessProfile()
    expect(profile.mcc).toBe("7298")
    expect(profile.product_description).toMatch(/sauna/i)
  })

  it("splits a full name and only passes a verified E.164 phone", () => {
    expect(
      hostConnectIndividualPrefill({ email: "a@b.co", full_name: "Casie Ann Capps", phone: "+12065550100", phone_verified: true })
    ).toEqual({ email: "a@b.co", first_name: "Casie", last_name: "Ann Capps", phone: "+12065550100" })
    expect(hostConnectIndividualPrefill({ first_name: "Dom", phone: "206-555-0100", phone_verified: true })).toEqual({
      first_name: "Dom",
    })
    expect(hostConnectIndividualPrefill({ phone: "+12065550100", phone_verified: false })).toEqual({})
  })
})
