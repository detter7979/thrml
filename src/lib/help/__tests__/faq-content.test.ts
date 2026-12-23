import { describe, expect, it } from "vitest"

import { FULL_REFUND_WINDOW_HOURS } from "@/lib/cancellations"
import { buildFaqSections } from "@/lib/help/faq-content"

const input = { guestFeePercent: 5, hostFeePercent: 20, preLaunch: true, launchLabel: "January 14", saunasOnly: true }
const answer = (question: string, over = {}) =>
  buildFaqSections({ ...input, ...over })
    .flatMap((section) => section.items)
    .find((item) => item.question === question)?.answer ?? ""

describe("FAQ answers", () => {
  it("uses the current fees", () => {
    expect(answer("What does it cost to book?", { guestFeePercent: 6 })).toContain("6% service fee")
    expect(answer("What does hosting cost?")).toContain("20% host fee from each booking, so you keep 80%")
  })

  it("says bookings aren't open until launch, then stops", () => {
    expect(answer("Where and when can I book?")).toContain("bookings open January 14")
    expect(answer("Where and when can I book?", { preLaunch: false })).not.toContain("January 14")
  })

  it("matches the refund windows the site applies", () => {
    const text = answer("What is the cancellation policy?")
    expect(text).toContain(`Flexible gives a full refund up to ${FULL_REFUND_WINDOW_HOURS.Flexible} hours`)
    expect(text).toContain(`Moderate up to ${FULL_REFUND_WINDOW_HOURS.Moderate} hours`)
    expect(text).toContain(`Strict gives a full refund up to ${FULL_REFUND_WINDOW_HOURS.Strict} hours`)
  })
})
