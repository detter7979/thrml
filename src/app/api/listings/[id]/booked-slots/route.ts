import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/** How long an unpaid checkout holds its slot. Matches reserve_booked_slot_atomic. */
const PENDING_PAYMENT_HOLD_MS = 15 * 60 * 1000

/**
 * Taken time ranges for one listing on one day, for the booking calendar. Readable signed out:
 * booked_slots RLS only lets signed-in users read it, so logged-out visitors saw every slot as open.
 * Returns times only, nothing about who booked.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, { maxRequests: 60, windowMs: 60 * 1000, identifier: "booked-slots" })
  if (limited) return limited

  const { id } = await params
  const date = req.nextUrl.searchParams.get("date") ?? ""
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from("booked_slots")
    .select("start_time, end_time, status, created_at")
    .eq("listing_id", id)
    .eq("session_date", date)
    .in("status", ["pending_payment", "confirmed"])

  if (error) return NextResponse.json({ error: "Unable to load availability" }, { status: 500 })

  const holdCutoff = Date.now() - PENDING_PAYMENT_HOLD_MS
  const slots = (data ?? [])
    .filter((row) => {
      if (row.status === "confirmed") return true
      const created = typeof row.created_at === "string" ? new Date(row.created_at).getTime() : NaN
      return !Number.isFinite(created) || created >= holdCutoff
    })
    .map((row) => ({ start_time: String(row.start_time), end_time: String(row.end_time) }))

  return NextResponse.json({ slots }, { headers: { "Cache-Control": "no-store" } })
}
