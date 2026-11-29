import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"

const payloadSchema = z.object({
  status: z.enum(["upheld", "dismissed", "open"]),
  note: z.string().trim().max(1000).optional(),
})

/** Uphold (counts as a strike), dismiss (doesn't count), or reopen a host's report. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  const { status, note } = parsed.data
  if (status === "upheld" && (!note || note.length < 5)) {
    return NextResponse.json({ error: "Add a short note on why you're upholding it." }, { status: 400 })
  }

  const { data: before } = await admin.from("booking_reports").select("id, status, subject_user_id").eq("id", id).maybeSingle()
  if (!before) return NextResponse.json({ error: "Report not found" }, { status: 404 })

  const resolved = status !== "open"
  const { error: updateError } = await admin
    .from("booking_reports")
    .update({
      status,
      admin_note: note ?? null,
      resolved_by: resolved ? user.id : null,
      resolved_at: resolved ? new Date().toISOString() : null,
    })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  await logAdminAction(admin, {
    adminId: user.id,
    action: "report_resolve",
    targetType: "booking_report",
    targetId: id,
    details: { status, previous_status: before.status, subject_user_id: before.subject_user_id, note: note ?? null },
  })

  return NextResponse.json({ success: true, status })
}
