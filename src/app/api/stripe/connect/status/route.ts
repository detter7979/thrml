import { NextResponse } from "next/server"

import { syncStripeConnectStatus } from "@/lib/stripe-connect-sync"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export async function GET() {
  try {
    const supabase = await createClient()
    const admin = createAdminClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("stripe_account_id")
      .eq("id", user.id)
      .single()

    if (profileError || !profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 })
    }

    if (!profile.stripe_account_id) {
      return NextResponse.json({
        onboarding_complete: false,
        payouts_enabled: false,
        charges_enabled: false,
      })
    }
    const isMockHost = profile.stripe_account_id?.startsWith("acct_mock_") // TODO(pre-launch): isMockHost bypass - returns fake enabled status. Remove when Stripe goes live.
    if (isMockHost) {
      return NextResponse.json({
        onboarding_complete: true,
        payouts_enabled: true,
        charges_enabled: true,
      })
    }

    const status = await syncStripeConnectStatus(user.id, profile.stripe_account_id)

    return NextResponse.json({
      onboarding_complete: status.onboardingComplete,
      payouts_enabled: status.payoutsEnabled,
      charges_enabled: status.chargesEnabled,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sync Stripe Connect status."
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
