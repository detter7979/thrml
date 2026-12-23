import { NextResponse } from "next/server"

import { closeAccount } from "@/lib/account/closure"
import { sendAccountDeletionRequestedEmail } from "@/lib/emails/account-deletion"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export async function POST() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const result = await closeAccount(createAdminClient(), user.id)
    if (!result.alreadyRequested) {
      await sendAccountDeletionRequestedEmail({
        userId: user.id,
        email: user.email,
        firstName: result.fullName?.split(/\s+/)[0] ?? null,
        graceEndsAt: result.endsAt,
        listingsPaused: result.listingsPaused,
      }).catch((error) => console.error("[account/close] email failed", error))
    }
    return NextResponse.json({
      success: true,
      alreadyRequested: result.alreadyRequested,
      graceEndsAt: result.endsAt.toISOString(),
    })
  } catch (error) {
    console.error("[account/close] failed", user.id, error)
    return NextResponse.json({ error: "We couldn't close your account. Please try again." }, { status: 500 })
  }
}
