import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }))

import { emailsWithRecentOrDueDigest } from "@/lib/emails/newsletter-digest"

const DAY = 24 * 60 * 60 * 1000
const now = Date.parse("2026-11-30T14:00:00Z")
const ago = (days: number) => new Date(now - days * DAY).toISOString()

describe("emailsWithRecentOrDueDigest", () => {
  it("skips only people with a digest in the last 2 days or due this run", () => {
    const skip = emailsWithRecentOrDueDigest(
      [
        { email: "Recent@Example.com", last_weekly_digest_sent_at: ago(1) },
        { email: "mid@example.com", last_weekly_digest_sent_at: ago(3) },
        { email: "due@example.com", last_weekly_digest_sent_at: ago(8) },
        { email: "never@example.com", last_weekly_digest_sent_at: null },
      ],
      now
    )
    expect(skip.has("recent@example.com")).toBe(true)
    expect(skip.has("mid@example.com")).toBe(false)
    expect(skip.has("due@example.com")).toBe(true)
    expect(skip.has("never@example.com")).toBe(true)
  })
})
