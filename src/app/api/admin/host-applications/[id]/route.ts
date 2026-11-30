import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { APPLICATION_STATUSES, markHostIntent } from "@/lib/host/host-applications"

const payloadSchema = z
  .object({
    status: z.enum(APPLICATION_STATUSES).optional(),
    admin_note: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.status !== undefined || v.admin_note !== undefined, "Nothing to update")

/** PATCH /api/admin/host-applications/:id — move an application through review or add a note. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })

  const { error: updateError } = await admin
    .from("host_applications")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  // Accepting someone (founding or shortlisted) switches their account to the host dashboard,
  // so they land on "list your space" instead of the guest home.
  let linkedUserId: string | null = null
  if (parsed.data.status === "founding" || parsed.data.status === "shortlisted") {
    const { data: application } = await admin
      .from("host_applications")
      .select("user_id, email")
      .eq("id", id)
      .maybeSingle()
    if (application) {
      linkedUserId = await markHostIntent(admin, {
        userId: (application.user_id as string | null) ?? null,
        email: (application.email as string | null) ?? null,
      })
      if (linkedUserId && !application.user_id) {
        await admin.from("host_applications").update({ user_id: linkedUserId }).eq("id", id)
      }
    }
  }

  await logAdminAction(admin, {
    adminId: user.id,
    action: "host_application_update",
    targetType: "host_application",
    targetId: id,
    details: { ...parsed.data, linked_user_id: linkedUserId },
  })
  return NextResponse.json({ success: true, linkedUserId })
}
