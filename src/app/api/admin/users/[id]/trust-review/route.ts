import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"

const payloadSchema = z.object({ note: z.string().trim().min(5).max(1000) })

/**
 * "Reviewed, no action": takes the user off the review list. They come back only if new
 * evidence arrives after this review.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Add a short note (5+ characters)." }, { status: 400 })

  const reviewedAt = new Date().toISOString()
  const { error: updateError } = await admin
    .from("profiles")
    .update({ trust_reviewed_at: reviewedAt, trust_review_note: parsed.data.note })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  await logAdminAction(admin, {
    adminId: user.id,
    action: "trust_review",
    targetType: "user",
    targetId: id,
    details: { note: parsed.data.note },
  })

  return NextResponse.json({ success: true, trust_reviewed_at: reviewedAt })
}
