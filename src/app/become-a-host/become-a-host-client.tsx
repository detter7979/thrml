"use client"

import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import Link from "next/link"
import { CalendarCheck, Camera, Wallet } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"

import { trackMetaEvent } from "@/components/meta-pixel"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { usePlatformFeePercents } from "@/contexts/platform-fees-context"
import { trackGaEvent } from "@/lib/analytics/ga"
import { formatHostKeepPercent } from "@/lib/fees"
import { hasCompletedHostOnboarding, hostLoginHref, hostSignupHref } from "@/lib/host/host-funnel"
import { HOST_NEW_LISTING_PATH } from "@/lib/host/is-host-user"
import { nextHostUiIntent } from "@/lib/host/promote-host-profile"
import { trackBecomeHostClick, trackHostOnboardingComplete } from "@/lib/tracking/google-ads"
import { LEGAL_VERSIONS } from "@/lib/legal-config"
import { META_EVENT_HOST_ONBOARDING_STARTED } from "@/lib/meta-capi"
import { createClient } from "@/lib/supabase/client"

import { HostLandingIntro } from "./host-landing-intro"
const TOTAL_STEPS = 3

/**
 * Host signup KPI: the user has an account and has begun onboarding (reached step 2), either right after
 * signing up from this page or by continuing while already signed in. Same name in GA4 and Meta (Pixel +
 * CAPI); fires once per browser session so a refresh doesn't double count.
 */
function trackHostOnboardingStarted(source: "resumed_after_signup" | "signed_in") {
  const key = "thrml_host_onboarding_started"
  try {
    if (window.sessionStorage.getItem(key)) return
    window.sessionStorage.setItem(key, "1")
  } catch {
    // Storage unavailable (private mode): still fire once for this page view.
  }
  trackGaEvent(META_EVENT_HOST_ONBOARDING_STARTED, { source })
  trackMetaEvent(
    META_EVENT_HOST_ONBOARDING_STARTED,
    { content_name: "host_onboarding_started", content_type: "host_onboarding", source },
    { custom: true },
  )
}

function ProgressBar({ step }: { step: number }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-neutral-400">
        <span>
          Step {step} of {TOTAL_STEPS}
        </span>
        <span>{Math.round((step / TOTAL_STEPS) * 100)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
        <div
          className="h-full rounded-full bg-[#C4623A] transition-all duration-500"
          style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
        />
      </div>
    </div>
  )
}

function HowItWorksAnimation() {
  return (
    <div className="flex select-none items-center justify-center gap-0 py-8">
      <div className="animate-[fadeSlideIn_0.5s_ease_0.1s_both] flex flex-col items-center gap-2">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-[#F5D5C8] bg-[#FFF5F0]">
          <Camera className="size-7 text-[#C4623A]" strokeWidth={1.5} aria-hidden />
        </div>
        <span className="w-16 text-center text-xs font-medium text-neutral-600">List your space</span>
      </div>

      <div className="animate-[fadeSlideIn_0.5s_ease_0.35s_both] flex items-center px-1 pb-6">
        <div className="flex gap-0.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="size-1 animate-[pulse_1.5s_ease_infinite] rounded-full bg-[#C4623A]"
              style={{ animationDelay: `${i * 0.15}s` }}
            />
          ))}
        </div>
      </div>

      <div className="animate-[fadeSlideIn_0.5s_ease_0.4s_both] flex flex-col items-center gap-2">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-[#F5D5C8] bg-[#FFF5F0]">
          <CalendarCheck className="size-7 text-[#C4623A]" strokeWidth={1.5} aria-hidden />
        </div>
        <span className="w-16 text-center text-xs font-medium text-neutral-600">Guest books</span>
      </div>

      <div className="animate-[fadeSlideIn_0.5s_ease_0.65s_both] flex items-center px-1 pb-6">
        <div className="flex gap-0.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="size-1 animate-[pulse_1.5s_ease_infinite] rounded-full bg-[#C4623A]"
              style={{ animationDelay: `${i * 0.15 + 0.75}s` }}
            />
          ))}
        </div>
      </div>

      <div className="animate-[fadeSlideIn_0.5s_ease_0.7s_both] flex flex-col items-center gap-2">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-[#F5D5C8] bg-[#FFF5F0]">
          <Wallet className="size-7 text-[#C4623A]" strokeWidth={1.5} aria-hidden />
        </div>
        <span className="w-16 text-center text-xs font-medium text-neutral-600">You earn</span>
      </div>
    </div>
  )
}

const GROUND_RULES = [
  {
    icon: "✅",
    title: "Describe your space accurately",
    body: "Photos and descriptions should honestly represent what guests will experience.",
  },
  {
    icon: "🧹",
    title: "Keep it clean and ready",
    body: "Your space should be clean, functional, and prepared before each session.",
  },
  {
    icon: "💬",
    title: "Respond promptly",
    body: "Answer booking requests within 24 hours, or an hour before the session if that's sooner. After that they expire.",
  },
  {
    icon: "📋",
    title: "Set your house rules clearly",
    body: "Use your listing to communicate expectations - guests agree to your rules at checkout.",
  },
  {
    icon: "💳",
    title: "Payments through thrml only",
    body: "Never accept payment outside the platform. thrml handles all transactions securely.",
  },
]

export type FoundingOffer = { feePercent: number; windowDays: number; spotsLeft: number; cap: number }

export function BecomeAHostClient({
  guestBookingsOpen = false,
  saunasOnly = true,
  foundingOffer = null,
  applicationsMode = false,
}: {
  guestBookingsOpen?: boolean
  saunasOnly?: boolean
  foundingOffer?: FoundingOffer | null
  /** Founding-host phase: send new visitors to the application instead of signup. */
  applicationsMode?: boolean
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const resumingAfterSignup = searchParams.get("resume") === "1"
  // Invited hosts skip the application with ?start=1 (or are resuming after signup).
  const invited = searchParams.get("start") === "1"
  const sendToApplication = applicationsMode && !invited && !resumingAfterSignup
  const { hostFeePercent } = usePlatformFeePercents()
  const hostKeepLabel = formatHostKeepPercent(hostFeePercent)
  const [step, setStep] = useState(1)
  const [rulesAccepted, setRulesAccepted] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // null = still checking. Signed-out visitors create an account right after the pitch so we
  // capture their email (and can remind them) before the ground rules and host terms.
  const [signedIn, setSignedIn] = useState<boolean | null>(null)

  useEffect(() => {
    // Landing-page view (step 1). Distinct from host_onboarding_started, which needs an account.
    trackGaEvent("host_landing_view", { step: 1 })
    // Custom host event — ViewContent is reserved for guest listing views (C012 optimizes on it).
    trackMetaEvent(
      "host_onboarding_viewed",
      { content_name: "host_onboarding_start", content_type: "host_onboarding" },
      { custom: true }
    )
  }, [])

  useEffect(() => {
    let cancelled = false

    async function redirectExistingHost() {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (cancelled) return
      setSignedIn(Boolean(user))
      if (!user) return

      const [{ count: listingCount }, { data: profile }] = await Promise.all([
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("host_id", user.id)
          .eq("is_active", true),
        supabase.from("profiles").select("host_terms_accepted").eq("id", user.id).maybeSingle(),
      ])

      if (
        !cancelled &&
        hasCompletedHostOnboarding({
          activeListingCount: listingCount ?? 0,
          hostTermsAccepted: profile?.host_terms_accepted,
        })
      ) {
        router.replace(HOST_NEW_LISTING_PATH)
        return
      }

      if (!cancelled && resumingAfterSignup) {
        setStep(2)
        trackGaEvent("host_onboarding_step", { step: 2, resumed_after_signup: true })
        trackHostOnboardingStarted("resumed_after_signup")
      }
    }

    void redirectExistingHost()
    return () => {
      cancelled = true
    }
  }, [router, resumingAfterSignup])

  function handleStep1Continue(placement: "hero" | "footer" = "hero") {
    // Phase 1 host conversion for paid traffic: ads land here directly, so the on-page CTA is
    // the "become a host" click (the nav/dashboard links fire the same event elsewhere).
    trackBecomeHostClick("/become-a-host", `landing_${placement}`)
    trackMetaEvent(
      "become_host_click",
      { content_name: "become_a_host", source: `landing_${placement}` },
      { custom: true }
    )
    if (sendToApplication) {
      trackGaEvent("host_application_redirect", { step: 1, placement })
      const query = typeof window !== "undefined" ? window.location.search : ""
      router.push(`/become-a-host/apply${query}`)
      return
    }
    if (signedIn === false) {
      trackGaEvent("host_onboarding_signup_redirect", { step: 1, placement })
      router.push(hostSignupHref())
      return
    }
    setStep(2)
    trackGaEvent("host_onboarding_step", { step: 2 })
    trackHostOnboardingStarted("signed_in")
  }

  function handleRulesAccept() {
    if (!rulesAccepted) return
    setStep(3)
    trackGaEvent("host_onboarding_rules_accepted", { step: 3 })
    trackMetaEvent(
      "host_rules_accepted",
      { content_name: "host_onboarding_rules_accepted", content_type: "host_onboarding" },
      { custom: true }
    )
  }

  async function handleTermsAccept() {
    if (!termsAccepted) return
    setSaving(true)
    setError(null)

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setSaving(false)
        router.push(hostSignupHref())
        return
      }
      {
        const { data: profile } = await supabase
          .from("profiles")
          .select("ui_intent")
          .eq("id", user.id)
          .maybeSingle()

        const nextIntent = nextHostUiIntent(
          typeof profile?.ui_intent === "string" ? profile.ui_intent : null
        )
        const acceptRes = await fetch("/api/legal/accept-terms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docType: "host_terms",
            version: LEGAL_VERSIONS.HOST_AGREEMENT,
            ui_intent: nextIntent,
            is_host: true,
          }),
        })
        if (!acceptRes.ok) {
          const payload = (await acceptRes.json().catch(() => null)) as { error?: string } | null
          throw new Error(payload?.error ?? "Couldn't save your host agreement. Please try again.")
        }
      }

      trackGaEvent("host_onboarding_complete", {
        step: 3,
        terms_version: LEGAL_VERSIONS.HOST_AGREEMENT,
      })
      trackMetaEvent(
        "host_onboarding_complete",
        { content_name: "host_onboarding_complete", content_type: "host_onboarding" },
        { custom: true }
      )
      trackHostOnboardingComplete()

      router.push(HOST_NEW_LISTING_PATH)
      router.refresh()
    } catch {
      setError("Something went wrong. Please try again.")
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FCFAF7]">
      <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-6 py-5">
        <Link href="/" className="font-serif text-2xl lowercase tracking-tight text-[#1A1410]">
          thrml
        </Link>
        <Link href="/" className="text-sm text-neutral-400 hover:text-neutral-600">
          Exit
        </Link>
      </header>

      <main className="flex flex-1 flex-col items-center justify-start px-6 pt-4 pb-12">
        <div className="w-full max-w-lg space-y-6">
          {step > 1 ? <ProgressBar step={step} /> : null}
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            >
              {step === 1 ? (
                <HostLandingIntro
                  hostKeepLabel={hostKeepLabel}
                  hostFeePercent={hostFeePercent}
                  guestBookingsOpen={guestBookingsOpen}
                  saunasOnly={saunasOnly}
                  foundingOffer={foundingOffer}
                  signedOut={signedIn === false}
                  loginHref={hostLoginHref()}
                  onStart={handleStep1Continue}
                  applyFirst={sendToApplication}
                  howItWorks={<HowItWorksAnimation />}
                />
              ) : null}

              {step === 2 ? (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <h1 className="font-serif text-3xl text-[#1A1410]">A few ground rules</h1>
                    <p className="text-sm leading-relaxed text-neutral-500">
                      thrml hosts share a commitment to quality experiences. These are not complicated
                      - they are just good hosting.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {GROUND_RULES.map((rule) => (
                      <div
                        key={rule.title}
                        className="flex items-start gap-3 rounded-xl border border-neutral-100 bg-white p-4"
                      >
                        <span className="mt-0.5 shrink-0 text-xl">{rule.icon}</span>
                        <div>
                          <p className="text-sm font-medium text-[#1A1410]">{rule.title}</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{rule.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E7DED3] bg-white p-4">
                    <Checkbox
                      checked={rulesAccepted}
                      onCheckedChange={(checked) => setRulesAccepted(Boolean(checked))}
                      className="mt-0.5"
                    />
                    <span className="text-sm leading-relaxed text-[#1A1410]">
                      I understand and agree to host responsibly on thrml.
                    </span>
                  </label>

                  <Button
                    className="h-12 w-full rounded-full bg-[#C4623A] text-base font-medium text-white hover:bg-[#b05530] disabled:opacity-40"
                    onClick={handleRulesAccept}
                    disabled={!rulesAccepted}
                  >
                    Agree and continue →
                  </Button>

                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="w-full text-center text-xs text-neutral-400 hover:text-neutral-600"
                  >
                    ← Back
                  </button>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <h1 className="font-serif text-3xl text-[#1A1410]">Host agreement</h1>
                    <p className="text-sm leading-relaxed text-neutral-500">
                      A brief summary of what you are agreeing to as a thrml host.
                    </p>
                  </div>

                  <div className="space-y-4 rounded-xl border border-neutral-100 bg-white p-5 text-sm leading-relaxed text-[#2F241E]">
                    <div className="space-y-1">
                      <p className="font-semibold">Independent host status</p>
                      <p className="text-xs text-neutral-500">
                        You are an independent host, not an employee or agent of thrml. You are
                        responsible for the operation, safety, and condition of your space and the
                        experiences you provide.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold">Space safety and compliance</p>
                      <p className="text-xs text-neutral-500">
                        You confirm your space is safe, functional, and legally permitted for the
                        activities listed. You are responsible for ensuring your space meets any
                        applicable local regulations.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold">Liability insurance</p>
                      <p className="text-xs text-neutral-500">
                        thrml does not provide insurance for hosts or guests. You confirm that you carry liability
                        insurance covering paying guests (at least $500,000 per occurrence) and will keep it while
                        your listing is active. You don&apos;t need to send proof to list, but thrml may ask for it at any time.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold">Accurate listings</p>
                      <p className="text-xs text-neutral-500">
                        You agree to represent your space accurately and update your listing if
                        anything material changes. Misleading listings may result in removal from the
                        platform.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold">Platform payments</p>
                      <p className="text-xs text-neutral-500">
                        All payments must be processed through thrml. Accepting payment outside the
                        platform is a violation of the Host Terms and may result in account suspension.
                      </p>
                    </div>
                    <p className="border-t border-neutral-100 pt-3 text-xs text-neutral-400">
                      This is a summary. Read the full{" "}
                      <Link href="/legal/host-terms" target="_blank" className="underline">
                        Host Agreement
                      </Link>
                      , which also covers payouts, cancellations and safety standards. By agreeing,
                      you also accept thrml&apos;s{" "}
                      <Link href="/legal/terms" target="_blank" className="underline">
                        Terms of Service
                      </Link>{" "}
                      and{" "}
                      <Link href="/privacy" target="_blank" className="underline">
                        Privacy Policy
                      </Link>
                      . Version: {LEGAL_VERSIONS.HOST_AGREEMENT}
                    </p>
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E7DED3] bg-white p-4">
                    <Checkbox
                      checked={termsAccepted}
                      onCheckedChange={(checked) => setTermsAccepted(Boolean(checked))}
                      className="mt-0.5"
                    />
                    <span className="text-sm leading-relaxed text-[#1A1410]">
                      I accept the thrml Host Terms and confirm I have read the agreement above.
                    </span>
                  </label>

                  {error ? <p className="text-sm text-red-500">{error}</p> : null}

                  <Button
                    className="h-12 w-full rounded-full bg-[#C4623A] text-base font-medium text-white hover:bg-[#b05530] disabled:opacity-40"
                    onClick={handleTermsAccept}
                    disabled={!termsAccepted || saving}
                  >
                    {saving ? "Saving..." : "Start my listing →"}
                  </Button>

                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="w-full text-center text-xs text-neutral-400 hover:text-neutral-600"
                  >
                    ← Back
                  </button>
                </div>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  )
}
