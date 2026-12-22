import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it } from "vitest"

import { hostShareOfRefundCents } from "@/lib/finance/booking-economics"
import { buildDailyFinanceSnapshot } from "@/lib/finance/snapshot-builder"

type Row = Record<string, unknown>

/** Just enough of the Supabase query builder to run the snapshot against in-memory rows. */
function fakeAdmin(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = []
      const query = {
        select: () => query,
        eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), query),
        in: (col: string, v: readonly unknown[]) => (filters.push((r) => v.includes(r[col])), query),
        gte: (col: string, v: string) => (filters.push((r) => String(r[col]) >= v), query),
        lte: (col: string, v: string) => (filters.push((r) => String(r[col]) <= v), query),
        lt: (col: string, v: string) => (filters.push((r) => String(r[col]) < v), query),
        then: (resolve: (value: unknown) => unknown) => {
          const data = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
          return Promise.resolve({ data, error: null, count: data.length }).then(resolve)
        },
      }
      return query
    },
  } as unknown as SupabaseClient
}

const booking = (over: Row): Row => ({
  status: "confirmed",
  created_at: "2026-12-13T20:00:00.000Z",
  total_charged: 36.75,
  host_payout: 28,
  service_fee: 1.75,
  guest_fee: 1.75,
  host_fee: 7,
  subtotal: 35,
  refunded_amount: 0,
  ...over,
})
const refund = (id: string, cents: number, at = "2026-12-13T21:00:00.000Z"): Row => ({
  event_type: "refund",
  booking_id: id,
  amount_cents: -cents,
  occurred_at: at,
})

describe("hostShareOfRefundCents", () => {
  it("takes the host's proportional share", () => {
    expect(hostShareOfRefundCents(booking({}), 1750)).toBe(1400)
    expect(hostShareOfRefundCents(booking({}), 3675)).toBe(2800)
  })

  it("never takes back more than the host was owed across partial refunds", () => {
    const first = hostShareOfRefundCents(booking({}), 1750)
    const second = hostShareOfRefundCents(booking({}), 1925, 1750)
    expect(first + second).toBe(2800)
  })
})

describe("daily finance snapshot", () => {
  it("counts a cancelled booking's payment as well as its refund (Dec 13 reported -$42.50)", async () => {
    const snapshot = await buildDailyFinanceSnapshot(
      fakeAdmin({
        bookings: [
          booking({ id: "a", total_charged: 42, host_payout: 32, service_fee: 2 }),
          booking({ id: "b" }),
          booking({ id: "c" }),
          booking({ id: "d", status: "cancelled", total_charged: 73.5, host_payout: 56, service_fee: 3.5, refunded_amount: 70 }),
        ],
        financial_events: [refund("d", 7000)],
      }),
      "2026-12-13"
    )
    expect(snapshot.refunds_issued).toBe(70)
    // 10 + 8.75 + 8.75, plus the $3.50 service fee kept on the cancellation.
    expect(snapshot.net_platform_revenue).toBeCloseTo(31, 2)
    expect(
      snapshot.gross_booking_value - snapshot.refunds_issued - snapshot.host_payouts
    ).toBeCloseTo(snapshot.net_platform_revenue, 2)
  })

  it("nets to zero when a host cancels and the guest gets everything back", async () => {
    const snapshot = await buildDailyFinanceSnapshot(
      fakeAdmin({
        bookings: [booking({ id: "a", status: "cancelled", refunded_amount: 36.75 })],
        financial_events: [refund("a", 3675)],
      }),
      "2026-12-13"
    )
    expect(snapshot.net_platform_revenue).toBeCloseTo(0, 2)
    expect(snapshot.host_payouts).toBeCloseTo(0, 2)
  })

  it("keeps no-refund cancellations and drops requests that were never charged", async () => {
    const snapshot = await buildDailyFinanceSnapshot(
      fakeAdmin({
        bookings: [
          booking({ id: "strict", status: "cancelled" }),
          booking({ id: "hold-only", status: "cancelled" }),
        ],
        financial_events: [
          { event_type: "booking_capture", booking_id: "strict", amount_cents: 875, occurred_at: "2026-12-13T20:01:00.000Z" },
        ],
      }),
      "2026-12-13"
    )
    expect(snapshot.booking_count).toBe(1)
    expect(snapshot.net_platform_revenue).toBeCloseTo(8.75, 2)
  })

  it("subtracts a later refund on the day it happens", async () => {
    const admin = fakeAdmin({
      bookings: [booking({ id: "a", status: "cancelled", refunded_amount: 17.5 })],
      financial_events: [refund("a", 1750, "2026-12-15T10:00:00.000Z")],
    })
    expect((await buildDailyFinanceSnapshot(admin, "2026-12-13")).net_platform_revenue).toBeCloseTo(8.75, 2)
    expect((await buildDailyFinanceSnapshot(admin, "2026-12-15")).net_platform_revenue).toBeCloseTo(-3.5, 2)
  })
})
