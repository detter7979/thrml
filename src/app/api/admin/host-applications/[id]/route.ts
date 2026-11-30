import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { sendFoundingHostAcceptedEmail } from "@/lib/emails/host-applications"
import { fetchFoundingHostSettings } from "@/lib/host/founding-host"
import { parsePercentFromSetting } from "@/lib/fees"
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

  const { data: before } = await admin
    .from("host_applications")
    .select("status, email, full_name, user_id")
    .eq("id", id)
    .maybeSingle()
  if (!before) return NextResponse.json({ error: "Application not found" }, { status: 404 })

  const { error: updateError } = await admin
    .from("host_applications")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  // Accepting someone (founding or shortlisted) switches their account to the host dashboard,
  // so they land on "list your space" instead of the guest home.
  let linkedUserId: string | null = null
  if (parsed.data.status === "founding" || parsed.data.status === "shortlisted") {
    linkedUserId = await markHostIntent(admin, {
      userId: (before.user_id as string | null) ?? null,
      email: (before.email as string | null) ?? null,
    })
    if (linkedUserId && !before.user_id) {
      await admin.from("host_applications").update({ user_id: linkedUserId }).eq("id", id)
    }
  }

  // First time an application is accepted as founding, tell the applicant how to get live.
  let acceptanceEmailed = false
  if (parsed.data.status === "founding" && before.status !== "founding" && before.email) {
    const settings = await fetchFoundingHostSettings(admin)
    const { data: feeRow } = await admin.from("platform_settings").select("value").eq("key", "host_fee_percent").maybeSingle()
    const standardFeePercent = parsePercentFromSetting(feeRow?.value) ?? 20
    const result = await sendFoundingHostAcceptedEmail({
      to: before.email as string,
      userId: linkedUserId,
      fullName: (before.full_name as string | null) ?? null,
      hasAccount: Boolean(linkedUserId),
      feePercent: settings.feePercent,
      windowDays: settings.windowDays,
      standardFeePercent,
    }).catch((err: unknown) => {
      console.error("[host-applications] acceptance email failed", err)
      return { sent: false }
    })
    acceptanceEmailed = Boolean(result.sent)
  }

  await logAdminAction(admin, {
    adminId: user.id,
    action: "host_application_update",
    targetType: "host_application",
    targetId: id,
    details: { ...parsed.data, linked_user_id: linkedUserId, acceptance_emailed: acceptanceEmailed },
  })
  return NextResponse.json({ success: true, linkedUserId, acceptanceEmailed })
}
