import Stripe from "stripe"

import { stripe } from "@/lib/stripe"

export type StripeConnectStatus = {
  onboardingComplete: boolean
  payoutsEnabled: boolean
  chargesEnabled: boolean
}

export function getAppUrl(fallbackOrigin?: string) {
  return process.env.NEXT_PUBLIC_APP_URL || fallbackOrigin || "http://localhost:3000"
}

export function getStripeOnboardingUrls(appUrl: string) {
  return {
    refreshUrl: `${appUrl}/api/stripe/connect/refresh`,
    returnUrl: `${appUrl}/dashboard/account?stripe=success`,
  }
}

export function mapAccountStatus(account: Stripe.Account): StripeConnectStatus {
  return {
    onboardingComplete: Boolean(account.details_submitted),
    payoutsEnabled: Boolean(account.payouts_enabled),
    chargesEnabled: Boolean(account.charges_enabled),
  }
}

/**
 * Hosts are individuals renting out a home sauna, not businesses. Stripe's "business details"
 * step (industry, website, product description) is skipped when we prefill these, and asking only
 * for `transfers` (thrml charges guests, then transfers to hosts) avoids the extra card-payments
 * requirements (statement descriptor, support phone, business website).
 */
export const HOST_CONNECT_MCC = "7298" // Health and beauty spas
export const HOST_CONNECT_PRODUCT_DESCRIPTION =
  "Rents out a private home sauna to guests by the session through thrml (usethrml.com), which takes the booking and payment."

export function hostConnectBusinessProfile() {
  return {
    mcc: HOST_CONNECT_MCC,
    product_description: HOST_CONNECT_PRODUCT_DESCRIPTION,
  } satisfies Stripe.AccountCreateParams.BusinessProfile
}

export function hostConnectIndividualPrefill(profile: {
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  full_name?: string | null
  phone?: string | null
  phone_verified?: boolean | null
}): Stripe.AccountCreateParams.Individual {
  const parts = (profile.full_name ?? "").trim().split(/\s+/).filter(Boolean)
  const first = profile.first_name?.trim() || parts[0] || undefined
  const last = profile.last_name?.trim() || (parts.length > 1 ? parts.slice(1).join(" ") : undefined)
  const phone = profile.phone_verified && profile.phone?.trim().startsWith("+") ? profile.phone.trim() : undefined
  return {
    ...(profile.email ? { email: profile.email } : {}),
    ...(first ? { first_name: first } : {}),
    ...(last ? { last_name: last } : {}),
    ...(phone ? { phone } : {}),
  }
}

/**
 * For accounts created before the prefill (or that never finished onboarding): fill the business
 * profile and drop the card_payments request. Best effort; Stripe may refuse some fields once the
 * host has started onboarding, in which case the host just sees Stripe's questions as before.
 */
export async function ensureHostConnectAccountIsIndividual(accountId: string) {
  try {
    const account = await stripe.accounts.retrieve(accountId)
    if (account.details_submitted) return
    const update: Stripe.AccountUpdateParams = {}
    if (!account.business_profile?.mcc || !account.business_profile?.product_description) {
      update.business_profile = hostConnectBusinessProfile()
    }
    if (account.capabilities?.card_payments && account.capabilities.card_payments !== "active") {
      update.capabilities = { card_payments: { requested: false }, transfers: { requested: true } }
    }
    if (Object.keys(update).length > 0) await stripe.accounts.update(accountId, update)
  } catch (error) {
    console.warn("[stripe-connect] could not prefill existing account", {
      accountId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export async function createOnboardingLink(accountId: string, appUrl: string) {
  const urls = getStripeOnboardingUrls(appUrl)
  return stripe.accountLinks.create({
    account: accountId,
    refresh_url: urls.refreshUrl,
    return_url: urls.returnUrl,
    type: "account_onboarding",
  })
}

export function maskStripeAccountId(accountId: string | null | undefined) {
  if (!accountId) return null
  if (accountId.length <= 8) return accountId
  return `${accountId.slice(0, 8)}...${accountId.slice(-4)}`
}
