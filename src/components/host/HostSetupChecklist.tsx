import Link from "next/link"
import { Check } from "lucide-react"

import { draftProgressPercent, hostSetupSteps, type HostListingState } from "@/lib/host/host-funnel"
import { isSaunasOnlyLaunch } from "@/lib/launch-config"
import { maybeSyncStripeConnectStatus } from "@/lib/stripe-connect-sync"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/**
 * "Finish setting up" checklist for hosts: agreement → listing → identity → payouts.
 * Hidden once everything is done.
 */
export async function HostSetupChecklist({ userId }: { userId: string }) {
  const supabase = await createClient()
  const [{ data: profile }, { data: listingRows }, { data: draft }] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "host_terms_accepted, id_verified, stripe_payouts_enabled, stripe_onboarding_complete, stripe_account_id, stripe_connect_updated_at"
      )
      .eq("id", userId)
      .maybeSingle(),
    // approval_status isn't readable with the host's own session (column grant), so this read uses
    // the admin client, scoped to the signed-in host's own listings.
    createAdminClient()
      .from("listings")
      .select("is_active, is_draft, approval_status, deactivated_reason")
      .eq("host_id", userId)
      .eq("is_deleted", false),
    supabase.from("host_listing_drafts").select("step, total_steps").eq("host_id", userId).maybeSingle(),
  ])

  // Payouts: if a Stripe account exists but we've never seen payouts enabled, ask Stripe directly
  // (throttled) instead of trusting a webhook or an account-page visit to have synced it.
  const synced = await maybeSyncStripeConnectStatus({
    userId,
    stripeAccountId: profile?.stripe_account_id,
    payoutsEnabled: profile?.stripe_payouts_enabled === true,
    lastSyncedAt: profile?.stripe_connect_updated_at,
  })
  const payoutsEnabled = synced?.payoutsEnabled ?? profile?.stripe_payouts_enabled === true
  const payoutsStarted = Boolean(profile?.stripe_account_id)
  // Details submitted to Stripe, waiting on Stripe's review: nothing for the host to do.
  const payoutsInReview =
    !payoutsEnabled && (synced?.onboardingComplete ?? profile?.stripe_onboarding_complete === true)

  const submitted = (listingRows ?? []).filter((l) => l.is_draft !== true)
  const hasLiveListing = submitted.some((l) => l.is_active === true)
  // The furthest-along submitted listing decides what the listing step says.
  const listingState: HostListingState = hasLiveListing
    ? "live"
    : submitted.some((l) => l.approval_status === "approved" && l.deactivated_reason === "awaiting_id_verification")
      ? "awaiting_id"
      : submitted.some((l) => l.approval_status === "pending")
        ? "in_review"
        : submitted.some((l) => l.approval_status === "declined" || l.approval_status === "changes_requested")
          ? "changes_needed"
          : submitted.length > 0
            ? "in_review"
            : "none"
  const firstStep = isSaunasOnlyLaunch() ? 2 : 1
  const draftPercent =
    !hasLiveListing && draft && typeof draft.step === "number"
      ? draftProgressPercent(draft.step, Number(draft.total_steps ?? 5), firstStep)
      : null

  const { steps, completed, total } = hostSetupSteps({
    hostTermsAccepted: profile?.host_terms_accepted === true,
    hasLiveListing,
    draftPercent,
    idVerified: profile?.id_verified === true,
    payoutsEnabled,
    payoutsStarted,
    payoutsInReview,
    listingState,
  })

  // Everything done, or done apart from Stripe's review: nothing left for the host to do here.
  if (completed === total) return null
  if (steps.every((item) => item.done || item.waiting) && completed === total - 1) {
    return (
      <section className="rounded-2xl border border-[#EADFD4] bg-white p-5 shadow-sm">
        <h2 className="font-serif text-xl text-[#1A1410]">You&apos;re all set</h2>
        <p className="mt-1 text-sm text-[#7A6A5D]">
          Stripe is reviewing your payout details, usually within a day or two. Guests can see your sauna now and can
          book it as soon as Stripe finishes. We&apos;ll update this on our own.
        </p>
      </section>
    )
  }
  const nextStep = steps.find((item) => !item.done && !item.waiting)

  return (
    <section className="rounded-2xl border border-[#EADFD4] bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-xl text-[#1A1410]">Finish setting up</h2>
        <span className="text-xs font-medium text-[#7A6A5D]">
          {completed} of {total} done
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F3E8DE]">
        <div
          className="h-full rounded-full bg-[#C4623A] transition-all"
          style={{ width: `${(completed / total) * 100}%` }}
        />
      </div>
      <ol className="mt-4 space-y-2">
        {steps.map((item) => {
          const isNext = item.id === nextStep?.id
          return (
            <li
              key={item.id}
              className={`flex items-center gap-3 rounded-xl border px-3 py-3 ${
                isNext ? "border-[#E8C4B2] bg-[#FFF8F4]" : "border-[#F0E8E0]"
              }`}
            >
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs ${
                  item.done ? "border-[#2F7A46] bg-[#2F7A46] text-white" : "border-[#D8CBBE] text-transparent"
                }`}
                aria-hidden
              >
                <Check className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${item.done ? "text-[#7A6A5D] line-through" : "text-[#1A1410]"}`}>
                  {item.label}
                </p>
                {!item.done ? <p className="text-xs text-[#7A6A5D]">{item.detail}</p> : null}
              </div>
              {item.waiting ? (
                <span className="shrink-0 rounded-full bg-[#FFF4DB] px-3 py-1.5 text-xs font-medium text-[#8A5A00]">
                  In review
                </span>
              ) : !item.done ? (
                <Link
                  href={item.href}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${
                    isNext ? "bg-[#C4623A] text-white hover:bg-[#b05530]" : "text-[#8B4513] hover:underline"
                  }`}
                >
                  {item.cta}
                </Link>
              ) : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
