import { NextResponse } from "next/server"

import { markIdentityVerified } from "@/lib/host/identity"
import { retrieveVerificationSession } from "@/lib/stripe-identity"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/**
 * The host's ID verification status. While it's unfinished, this asks Stripe for the session's
 * real state, so the page doesn't sit on "processing" when the person closed Stripe's page
 * before submitting (Stripe sends no webhook for that) or when a webhook is late.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id_verification_status, id_verified, id_verified_at, stripe_identity_verification_id, full_name")
    .eq("id", user.id)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let status = (profile?.id_verification_status as string | null) ?? "not_started"
  let verified = Boolean(profile?.id_verified)
  let verifiedAt = (profile?.id_verified_at as string | null) ?? null
  const sessionId = (profile?.stripe_identity_verification_id as string | null) ?? null

  if (!verified && sessionId && status !== "not_started") {
    try {
      const session = await retrieveVerificationSession(sessionId)
      const admin = createAdminClient()
      if (session.status === "verified") {
        const newly = await markIdentityVerified(admin, user.id)
        verified = true
        status = "verified"
        verifiedAt = new Date().toISOString()
        if (newly) {
          const { sendHostIdentityVerifiedEmail } = await import("@/lib/emails/host-identity")
          await sendHostIdentityVerifiedEmail({
            profileId: user.id,
            fullName: (profile?.full_name as string | null) ?? null,
          }).catch((err) => console.error("[identity/status] verified email failed", err))
        }
      } else {
        // requires_input with no error = opened but not submitted yet; with an error = needs a retry.
        const next =
          session.status === "processing"
            ? "pending"
            : session.status === "canceled"
              ? "canceled"
              : session.status === "requires_input"
                ? session.last_error
                  ? "requires_input"
                  : "canceled"
                : status
        if (next !== status) {
          await admin.from("profiles").update({ id_verification_status: next }).eq("id", user.id)
          status = next
        }
      }
    } catch (err) {
      console.error("[identity/status] Stripe lookup failed", err instanceof Error ? err.message : err)
    }
  }

  return NextResponse.json({ status, verified, verifiedAt, sessionId })
}
