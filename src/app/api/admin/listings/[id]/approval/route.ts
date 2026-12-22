import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { missingAccessDetails } from "@/lib/access/access-readiness"
import { sendHostListingDecisionEmail } from "@/lib/emails/host-applications"

const payloadSchema = z.object({
  action: z.enum(["approve", "approve_founding", "decline"]),
  note: z.string().trim().max(1000).optional(),
  notify: z.boolean().optional(),
})

/**
 * PATCH /api/admin/listings/:id/approval
 *  approve           → approved + live
 *  approve_founding  → approved + live + claim a founding-host spot for the host (respects the cap)
 *  decline           → declined + hidden
 * Emails the host unless notify === false.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  const { action, note } = parsed.data
  const approved = action !== "decline"

  const { data: listing, error: readError } = await admin
    .from("listings")
    .select("id, host_id, title, is_deleted, access_type, access_code_template, access_code_type")
    .eq("id", id)
    .maybeSingle()
  if (readError || !listing || listing.is_deleted) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 })
  }

  // A live code-entry listing with no code leaves every guest without a way in.
  if (approved) {
    const missing = missingAccessDetails(listing)
    if (missing) {
      return NextResponse.json(
        {
          error:
            "This listing has no access code yet, so guests wouldn't get a way in. Ask the host to add it under Edit listing → Access, then approve.",
        },
        { status: 409 }
      )
    }
  }

  // A listing only goes live once the host has verified their ID. Approving an unverified host's
  // listing marks it approved and it goes live automatically when Stripe confirms their ID.
  let hostIdVerified = false
  if (approved && listing.host_id) {
    const { data: hostProfile } = await admin
      .from("profiles")
      .select("id_verified, is_banned")
      .eq("id", listing.host_id)
      .maybeSingle()
    if (hostProfile?.is_banned) {
      return NextResponse.json({ error: "This host's account is restricted. Unban them before approving." }, { status: 409 })
    }
    hostIdVerified = hostProfile?.id_verified === true
  }
  const awaitingId = approved && !hostIdVerified

  const now = new Date().toISOString()
  const { error: updateError } = await admin
    .from("listings")
    .update({
      approval_status: approved ? "approved" : "declined",
      approval_reviewed_at: now,
      approval_note: note ?? null,
      ...(approved && awaitingId
        ? { is_active: false, is_draft: false, deactivated_at: now, deactivated_reason: "awaiting_id_verification" }
        : approved
        ? { is_active: true, is_draft: false, deactivated_at: null, deactivated_reason: null }
        : { is_active: false, deactivated_at: now, deactivated_reason: "not_approved" }),
    })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  let hostEmail: string | null = null
  if (listing.host_id) {
    const { data: hostUser } = await admin.auth.admin.getUserById(listing.host_id)
    hostEmail = hostUser?.user?.email?.toLowerCase() ?? null
  }

  // A host whose application was accepted as founding gets the founding rate on plain "Approve" too.
  // Applications are matched by account, or by email if the application was never linked to one.
  let foundingApplicant = false
  if (action === "approve" && listing.host_id) {
    const { data: applications } = await admin
      .from("host_applications")
      .select("id, user_id, email")
      .eq("status", "founding")
    foundingApplicant = (applications ?? []).some(
      (application) =>
        application.user_id === listing.host_id ||
        (!application.user_id && hostEmail !== null && String(application.email ?? "").toLowerCase() === hostEmail)
    )
  }

  let founding = false
  if ((action === "approve_founding" || foundingApplicant) && listing.host_id) {
    const { data: claimed, error: claimError } = await admin.rpc("claim_founding_host", { p_host: listing.host_id })
    if (claimError) console.error("[admin approval] claim_founding_host failed", claimError.message)
    founding = claimed === true
  }

  // Keep the application record in step (matched by the host's email).
  if (listing.host_id && hostEmail) {
    await admin
      .from("host_applications")
      .update({
        status: approved ? (founding ? "founding" : "converted") : "waitlisted",
        user_id: listing.host_id,
        updated_at: now,
      })
      .eq("email", hostEmail)
  }

  if (parsed.data.notify !== false && hostEmail) {
    await sendHostListingDecisionEmail({
      to: hostEmail,
      userId: listing.host_id ?? null,
      listingId: id,
      title: typeof listing.title === "string" ? listing.title : null,
      approved,
      founding,
      awaitingIdVerification: awaitingId,
      note: note ?? null,
    }).catch((err) => console.error("[admin approval] host email failed", err))
  }

  await logAdminAction(admin, {
    adminId: user.id,
    action: "listing_approval",
    targetType: "listing",
    targetId: id,
    details: { action, founding, awaiting_id_verification: awaitingId, note: note ?? null },
  })

  return NextResponse.json({
    success: true,
    approval_status: approved ? "approved" : "declined",
    founding,
    awaitingIdVerification: awaitingId,
    foundingRequestedButFull: (action === "approve_founding" || foundingApplicant) && !founding,
  })
}
