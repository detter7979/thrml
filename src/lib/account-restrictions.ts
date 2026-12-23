import { NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"

export const ACCOUNT_RESTRICTED_MESSAGE =
  "Your account is restricted, so this action isn't available. If you think this is a mistake, email hello@usethrml.com and we'll review it."

/** True if an admin has banned this user. Fails open on a lookup error so a DB blip can't lock people out. */
export async function isUserBanned(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false
  const admin = createAdminClient()
  const { data, error } = await admin.from("profiles").select("is_banned").eq("id", userId).maybeSingle()
  if (error) {
    console.error("[account-restrictions] ban lookup failed", { userId, message: error.message })
    return false
  }
  return data?.is_banned === true
}

/**
 * Use in routes that create bookings, messages, listings or reviews. Returns a 403 response for
 * a banned user, or null to continue. Banned users can still read their data, cancel and contact
 * support, so they can wind down bookings and appeal.
 */
export async function restrictedResponseIfBanned(userId: string | null | undefined): Promise<NextResponse | null> {
  if (!(await isUserBanned(userId))) return null
  return NextResponse.json({ error: ACCOUNT_RESTRICTED_MESSAGE, code: "account_restricted" }, { status: 403 })
}

/** Stops a host putting a listing live while their account is closing. Null to continue. */
export async function closingResponse(userId: string): Promise<NextResponse | null> {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("deletion_requested_at")
    .eq("id", userId)
    .maybeSingle()
  if (!data?.deletion_requested_at) return null
  return NextResponse.json(
    { error: "Your account is closing. Reopen it from your Profile to publish a listing.", code: "account_closing" },
    { status: 409 }
  )
}
