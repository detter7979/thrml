import { NextResponse } from "next/server"

import { normalizeApprovalStatus } from "@/lib/host/listing-approval"

import { assertHostInsuranceAttested } from "@/lib/host/insurance-attestation"
import { assertPublishableListingCopy } from "@/lib/listings/host-claim-policy"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { restrictedResponseIfBanned, closingResponse } from "@/lib/account-restrictions"

export async function PATCH(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const restricted = await restrictedResponseIfBanned(user.id)
  if (restricted) return restricted
  const closing = await closingResponse(user.id)
  if (closing) return closing

  const { data: listing, error: listingError } = await supabase
    .from("listings")
    .select("title, description")
    .eq("id", id)
    .eq("host_id", user.id)
    .maybeSingle()

  if (listingError || !listing) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 })
  }

  // Unapproved listings can't go live (the DB trigger would silently keep them inactive).
  // approval_status isn't readable with the host's own session (column grant), so read it as admin,
  // scoped to this host's listing.
  const { data: approvalRow } = await createAdminClient()
    .from("listings")
    .select("approval_status")
    .eq("id", id)
    .eq("host_id", user.id)
    .maybeSingle()
  const approval = normalizeApprovalStatus(approvalRow?.approval_status)
  if (approval !== "approved") {
    return NextResponse.json(
      {
        error:
          approval === "pending"
            ? "This listing is waiting for approval. We'll email you as soon as it's live."
            : "This listing wasn't approved for the current round. Reply to our email if you have questions.",
      },
      { status: 409 }
    )
  }

  const { data: hostProfile } = await supabase
    .from("profiles")
    .select("id_verified")
    .eq("id", user.id)
    .maybeSingle()
  if (hostProfile?.id_verified !== true) {
    return NextResponse.json(
      {
        error: "Verify your ID before your listing can go live. You can do it in Dashboard → Account in about two minutes.",
        code: "id_verification_required",
      },
      { status: 409 }
    )
  }

  const claimCheck = assertPublishableListingCopy({
    title: typeof listing.title === "string" ? listing.title : "",
    description: typeof listing.description === "string" ? listing.description : "",
  })
  if (!claimCheck.ok) {
    return NextResponse.json({ error: claimCheck.error }, { status: 400 })
  }

  const attestationCheck = await assertHostInsuranceAttested(supabase, user.id)
  if (!attestationCheck.ok) {
    return NextResponse.json({ error: attestationCheck.error }, { status: 400 })
  }

  const updatePayload: Record<string, unknown> = {
    is_active: true,
    deactivated_at: null,
    deactivated_reason: null,
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { error } = await supabase
      .from("listings")
      .update(updatePayload)
      .eq("id", id)
      .eq("host_id", user.id)
    if (!error) return NextResponse.json({ success: true })

    const message = error.message ?? ""
    const missingColumnMatch = message.match(/'([^']+)' column/i)
    const missingColumn = missingColumnMatch?.[1]
    if (!missingColumn || !(missingColumn in updatePayload)) {
      return NextResponse.json({ error: message || "Unable to reactivate listing" }, { status: 500 })
    }
    delete updatePayload[missingColumn]
  }

  return NextResponse.json({ error: "Unable to reactivate listing" }, { status: 500 })
}
