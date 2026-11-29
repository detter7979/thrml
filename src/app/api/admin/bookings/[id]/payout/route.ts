import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"

const payloadSchema = z.object({
  action: z.enum(["hold", "release"]),
  note: z.string().trim().max(500).optional(),
})

/**
 * PATCH /api/admin/bookings/:id/payout
 *  hold    → the host payout won't be sent until an admin releases it
 *  release → clears the hold; the daily payout run sends it if nothing else blocks it
 *            (an open ticket or incident puts it straight back on hold)
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  const { action, note } = parsed.data

  const { data: booking } = await admin
    .from("bookings")
    .select("id, payout_status, payout_hold_reason")
    .eq("id", id)
    .maybeSingle()
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 })

  if (action === "hold" && !["pending", "failed", "held"].includes(String(booking.payout_status))) {
    return NextResponse.json(
      { error: `This payout is ${booking.payout_status}; only unpaid payouts can be held.` },
      { status: 409 }
    )
  }
  if (action === "release" && booking.payout_status !== "held") {
    return NextResponse.json({ error: "This payout isn't on hold." }, { status: 409 })
  }

  const update =
    action === "hold"
      ? { payout_status: "held", payout_hold_reason: "admin_hold" }
      : { payout_status: "pending", payout_hold_reason: null }
  const { error: updateError } = await admin.from("bookings").update(update).eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  await logAdminAction(admin, {
    adminId: user.id,
    action: "payout_hold",
    targetType: "booking",
    targetId: id,
    details: { action, note: note ?? null, previous_status: booking.payout_status, previous_reason: booking.payout_hold_reason },
  })

  return NextResponse.json({ success: true, ...update })
}
