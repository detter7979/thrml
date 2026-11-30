import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * Marks a host's ID as verified and puts live any approved listings that were waiting on it.
 * Used by the Stripe webhook and by the status check (in case the webhook is late or missing).
 * Returns true if the profile wasn't verified before this call.
 */
export async function markIdentityVerified(admin: SupabaseClient, profileId: string): Promise<boolean> {
  const { data: before } = await admin.from("profiles").select("id_verified").eq("id", profileId).maybeSingle()

  await admin
    .from("profiles")
    .update({ id_verified: true, id_verified_at: new Date().toISOString(), id_verification_status: "verified" })
    .eq("id", profileId)

  await admin
    .from("listings")
    .update({ is_active: true, deactivated_at: null, deactivated_reason: null })
    .eq("host_id", profileId)
    .eq("approval_status", "approved")
    .eq("deactivated_reason", "awaiting_id_verification")
    .eq("is_deleted", false)

  return before?.id_verified !== true
}
