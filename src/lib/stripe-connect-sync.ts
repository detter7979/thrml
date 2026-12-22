import { stripe } from "@/lib/stripe"
import { mapAccountStatus, type StripeConnectStatus } from "@/lib/stripe-connect"
import { createAdminClient } from "@/lib/supabase/admin"

/** Don't call Stripe more than once per this window from page renders. */
const SYNC_THROTTLE_MS = 2 * 60 * 1000

/**
 * Pull the host's Connect account status from Stripe and store it on the profile.
 * Used by /api/stripe/connect/status and by the host checklist, so a host who finished Stripe
 * onboarding but never came back through the account page (or whose webhook was missed) still
 * shows payouts as connected.
 */
export async function syncStripeConnectStatus(userId: string, stripeAccountId: string): Promise<StripeConnectStatus> {
  if (stripeAccountId.startsWith("acct_mock_")) { // TODO(pre-launch): isMockHost bypass - returns fake connected status. Remove when Stripe goes live.
    return { onboardingComplete: true, payoutsEnabled: true, chargesEnabled: true }
  }
  const account = await stripe.accounts.retrieve(stripeAccountId)
  const status = mapAccountStatus(account)
  await createAdminClient()
    .from("profiles")
    .update({
      stripe_onboarding_complete: status.onboardingComplete,
      stripe_payouts_enabled: status.payoutsEnabled,
      stripe_charges_enabled: status.chargesEnabled,
      stripe_connect_updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
  return status
}

/** Best-effort, throttled sync for server-rendered pages. Never throws. */
export async function maybeSyncStripeConnectStatus(input: {
  userId: string
  stripeAccountId: string | null | undefined
  payoutsEnabled: boolean
  lastSyncedAt: string | null | undefined
}): Promise<StripeConnectStatus | null> {
  if (!input.stripeAccountId || input.payoutsEnabled) return null
  const last = input.lastSyncedAt ? new Date(input.lastSyncedAt).getTime() : 0
  if (Number.isFinite(last) && Date.now() - last < SYNC_THROTTLE_MS) return null
  try {
    return await syncStripeConnectStatus(input.userId, input.stripeAccountId)
  } catch (error) {
    console.warn("[stripe-connect-sync] failed", error instanceof Error ? error.message : error)
    return null
  }
}
