import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { restrictedResponseIfBanned } from "@/lib/account-restrictions"
import { requireAuth } from "@/lib/auth-check"
import {
  approveRescheduleRequest,
  declineRescheduleRequest,
  withdrawRescheduleRequest,
} from "@/lib/bookings/reschedule-requests"
import { rateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

type Params = { id: string }

const decisionSchema = z.object({ action: z.enum(["approve", "decline"]) })

/** Host answers a guest's reschedule request. */
export async function POST(req: NextRequest, { params }: { params: Promise<Params> }) {
  const limited = await rateLimit(req, { maxRequests: 20, windowMs: 60 * 1000, identifier: "bookings" })
  if (limited) return limited

  const { id } = await params
  const parsed = decisionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })

  const { error: authError, session } = await requireAuth()
  if (authError || !session) {
    return authError ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const restricted = await restrictedResponseIfBanned(session.user.id)
  if (restricted) return restricted

  const admin = createAdminClient()
  const result =
    parsed.data.action === "approve"
      ? await approveRescheduleRequest({ admin, bookingId: id, hostUserId: session.user.id })
      : await declineRescheduleRequest({ admin, bookingId: id, hostUserId: session.user.id })

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ status: parsed.data.action === "approve" ? "approved" : "declined" })
}

/** Guest withdraws their pending request; the original time stands. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<Params> }) {
  const limited = await rateLimit(req, { maxRequests: 20, windowMs: 60 * 1000, identifier: "bookings" })
  if (limited) return limited

  const { id } = await params
  const { error: authError, session } = await requireAuth()
  if (authError || !session) {
    return authError ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const result = await withdrawRescheduleRequest({
    admin: createAdminClient(),
    bookingId: id,
    guestUserId: session.user.id,
  })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ status: "withdrawn" })
}
