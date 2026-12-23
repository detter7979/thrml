import { beforeEach, describe, expect, it } from "vitest"

import { closeAccount, reopenAccount } from "../closure"

type Row = Record<string, unknown>
let db: Record<string, Row[]>

/** Just enough of the Supabase query builder for closure.ts. */
function client() {
  return {
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = []
      let patch: Row | null = null
      const run = () => {
        const rows = db[table].filter((row) => filters.every((f) => f(row)))
        if (patch) rows.forEach((row) => Object.assign(row, patch))
        return rows
      }
      const query = {
        select: () => query,
        update: (value: Row) => ((patch = value), query),
        eq: (key: string, value: unknown) => (filters.push((r) => r[key] === value), query),
        not: (key: string) => (filters.push((r) => r[key] != null), query),
        maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(resolve),
      }
      return query
    },
  } as never
}

describe("closing and reopening an account", () => {
  beforeEach(() => {
    db = {
      profiles: [{ id: "h", full_name: "Pat Lee", deletion_requested_at: null, is_deleted: false, is_banned: false }],
      listings: [
        { id: "live", host_id: "h", is_active: true, is_deleted: false, deactivated_reason: null },
        { id: "paused", host_id: "h", is_active: false, is_deleted: false, deactivated_reason: "reported" },
        { id: "other", host_id: "x", is_active: true, is_deleted: false, deactivated_reason: null },
      ],
    }
  })
  const active = () => db.listings.filter((l) => l.is_active).map((l) => l.id)

  it("takes the host's listings offline, then brings back only those", async () => {
    expect((await closeAccount(client(), "h")).listingsPaused).toBe(1)
    expect(active()).toEqual(["other"])
    expect(await reopenAccount(client(), "h")).toMatchObject({ reopened: true, listingsRestored: 1 })
    expect(active()).toEqual(["live", "other"])
    expect(db.profiles[0].deletion_requested_at).toBeNull()
  })
  it("keeps the first closing date when asked twice", async () => {
    await closeAccount(client(), "h")
    const first = db.profiles[0].deletion_requested_at
    expect((await closeAccount(client(), "h")).alreadyRequested).toBe(true)
    expect(db.profiles[0].deletion_requested_at).toBe(first)
  })
  it("doesn't put a banned host's listings back online", async () => {
    await closeAccount(client(), "h")
    db.profiles[0].is_banned = true
    await reopenAccount(client(), "h")
    expect(active()).toEqual(["other"])
    expect(db.listings[0].deactivated_reason).toBe("host_banned")
  })
  it("can't restore an erased account", async () => {
    db.profiles[0].is_deleted = true
    expect((await reopenAccount(client(), "h")).reopened).toBe(false)
  })
})
