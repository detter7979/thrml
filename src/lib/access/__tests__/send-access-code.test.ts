import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  booking: {} as Record<string, unknown>,
  messages: 0,
  sendEmail: vi.fn(),
}))

vi.mock("@/lib/emails/send", () => ({ sendEmail: state.sendEmail, resolveResendFrom: () => "x" }))
vi.mock("@/lib/messaging/conversations", () => ({ getOrCreateConversation: async () => "c1" }))
vi.mock("@react-email/render", () => ({ render: async () => "<p/>" }))
vi.mock("../../../../emails/AccessCodeEmail", () => ({ default: () => null }))
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "guest@example.com" } } }) } },
    from(table: string) {
      let patch: Record<string, unknown> | null = null
      let onlyUnsent = false
      const run = () => {
        if (table === "listings") {
          return { data: { id: "l1", host_id: "h", title: "Sauna", access_type: "code", access_code_template: "4444" }, error: null }
        }
        if (table !== "bookings") return { data: { id: "p", full_name: "Pat" }, error: null }
        if (patch) {
          if (onlyUnsent && state.booking.access_code_sent_at) return { data: null, error: null }
          Object.assign(state.booking, patch)
        }
        return { data: { ...state.booking }, error: null }
      }
      const query = {
        select: () => query,
        eq: () => query,
        is: () => ((onlyUnsent = true), query),
        update: (value: Record<string, unknown>) => ((patch = value), query),
        insert: async () => ((state.messages += 1), { error: null }),
        maybeSingle: async () => run(),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
      }
      return query
    },
  }),
}))

import { sendAccessCode } from "@/lib/access/send-access-code"

describe("sendAccessCode once", () => {
  beforeEach(() => {
    state.booking = { id: "b1", guest_id: "g", host_id: "h", listing_id: "l1", session_date: "2026-12-15", start_time: "09:00", duration_hours: 1, access_code_sent_at: null }
    state.messages = 0
    state.sendEmail.mockReset().mockResolvedValue({ sent: true })
  })

  it("sends one email and one message when approval and webhook race", async () => {
    const results = await Promise.all([sendAccessCode("b1", { once: true }), sendAccessCode("b1", { once: true })])
    expect(results.every((r) => r.sent)).toBe(true)
    expect(state.sendEmail).toHaveBeenCalledTimes(1)
    expect(state.messages).toBe(1)
  })

  it("releases the claim if the email fails, so the next run retries", async () => {
    state.sendEmail.mockResolvedValueOnce({ sent: false, error: "down" })
    expect((await sendAccessCode("b1", { once: true })).sent).toBe(false)
    expect((await sendAccessCode("b1", { once: true })).sent).toBe(true)
    expect(state.sendEmail).toHaveBeenCalledTimes(2)
  })

  it("still lets a host resend by hand", async () => {
    await sendAccessCode("b1", { once: true })
    await sendAccessCode("b1")
    expect(state.sendEmail).toHaveBeenCalledTimes(2)
    expect(state.messages).toBe(1)
  })
})
