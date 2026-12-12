"use client"

import dynamic from "next/dynamic"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { CheckCircle2, ChevronDown, Loader2 } from "lucide-react"

const ListingGrid = dynamic(
  () => import("@/components/listings/ListingGrid").then((m) => m.ListingGrid),
  { ssr: true }
)
import { trackMetaEvent } from "@/components/meta-pixel"
import { HeroVideo } from "@/components/marketing/hero-video"
import { LaunchNotifyForm } from "@/components/marketing/launch-notify-form"
import { Button } from "@/components/ui/button"
import {
  FALLBACK_SERVICE_TYPES,
  isServiceTypeId,
  type ServiceTypeMeta,
} from "@/lib/service-types"
import { trackGaEvent } from "@/lib/analytics/ga"
import { isSaunasOnlyLaunch } from "@/lib/launch-config"
import { useScrollReveal } from "@/hooks/useScrollReveal"
import { pickPrimaryListingPhotoUrl } from "@/lib/listings/listing-photos"
import type { HomeListingCardRow } from "@/lib/listings/home-listings"
import { useViewer } from "@/hooks/useViewerRole"

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const pageXClass = "px-5 md:px-8"

const pillButtonClass =
  "inline-flex h-[52px] min-h-[52px] w-full items-center justify-center rounded-full px-8 text-base font-medium md:h-14 md:w-auto"
const heroPrimaryCtaClass =
  `${pillButtonClass} bg-[#C75B3A] text-white transition-colors hover:bg-[#B44D31]`
const heroSecondaryCtaClass =
  `${pillButtonClass} border border-white/35 bg-transparent text-[#F5EFE8] shadow-none transition-colors hover:bg-white/10 hover:text-[#F5EFE8]`
const newsletterButtonClass =
  `${pillButtonClass} bg-[#C75B3A] text-white hover:bg-[#B45033] disabled:cursor-not-allowed disabled:opacity-80`

type HomePageClientProps = {
  initialListings: HomeListingCardRow[]
  totalActiveListingsCount: number
  /** Before the public guest launch: the email section becomes the launch list. */
  preLaunch?: boolean
  launchLabel?: string
}

export function HomePageClient({ initialListings, preLaunch = false }: HomePageClientProps) {
  // Signed-in hosts get a way back to their dashboard instead of "Become a Host".
  const viewer = useViewer()
  const isHost = viewer.role === "host"
  // Hosts still setting up go to the checklist; active hosts go to their saunas.
  const hostPrimaryCta = viewer.hostSetupDone
    ? { href: "/dashboard/listings", label: "Manage my saunas" }
    : { href: "/dashboard", label: "Finish host setup" }
  const [newsletterEmail, setNewsletterEmail] = useState("")
  const [newsletterStatus, setNewsletterStatus] = useState<"idle" | "loading" | "success">("idle")
  const [newsletterError, setNewsletterError] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>(isSaunasOnlyLaunch() ? "sauna" : "all")
  const [listings] = useState<HomeListingCardRow[]>(initialListings)
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeMeta[]>(FALLBACK_SERVICE_TYPES)
  const loading = false
  const [showScrollCue, setShowScrollCue] = useState(true)
  const newsletterInputRef = useRef<HTMLInputElement>(null)
  const listingsRef = useScrollReveal<HTMLElement>()

  useEffect(() => {
    const onScroll = () => {
      setShowScrollCue(window.scrollY < window.innerHeight * 0.25)
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadServiceTypes = async () => {
      try {
        const response = await fetch("/api/service-types")
        const payload = (await response.json()) as { serviceTypes?: ServiceTypeMeta[] }
        if (!cancelled && payload.serviceTypes?.length) {
          setServiceTypes(payload.serviceTypes)
        }
      } catch {
        // Keep fallback service types.
      }
    }
    void loadServiceTypes()
    return () => {
      cancelled = true
    }
  }, [])

  const serviceTypeMap = useMemo(
    () => new Map(serviceTypes.map((serviceType) => [serviceType.id, serviceType])),
    [serviceTypes]
  )

  const filteredListings = useMemo(() => {
    return listings
      .filter((item) => {
        const listingServiceType = (item.service_type ?? "sauna").toLowerCase()
        const matchesLaunchScope = isSaunasOnlyLaunch() ? listingServiceType === "sauna" : true
        const matchesFilter = filter === "all" || listingServiceType === filter
        return matchesLaunchScope && matchesFilter
      })
      .map((item) => {
        const serviceTypeId =
          typeof item.service_type === "string" && isServiceTypeId(item.service_type)
            ? item.service_type
            : "sauna"
        const serviceTypeMeta = serviceTypeMap.get(serviceTypeId)

        return {
          id: item.id,
          title: item.title ?? "thrml Listing",
          location: item.location ?? "Location available after booking",
          serviceTypeName: serviceTypeMeta?.display_name ?? "Sauna",
          serviceTypeIcon: serviceTypeMeta?.icon ?? "🔥",
          bookingModel: serviceTypeMeta?.booking_model ?? "hourly",
          photoUrl: pickPrimaryListingPhotoUrl(item.listing_photos),
          priceSolo: Number(item.price_solo ?? 0),
          rating: Number(item.listing_ratings?.[0]?.avg_overall ?? 0) || undefined,
          reviewCount: Number(item.listing_ratings?.[0]?.review_count ?? 0) || undefined,
        }
      })
  }, [filter, listings, serviceTypeMap])

  const skeletonCards = new Array(6).fill(null)

  async function handleNewsletterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newsletterStatus !== "idle") return
    const formData = new FormData(event.currentTarget)
    const website = typeof formData.get("website") === "string" ? (formData.get("website") as string).trim() : ""

    const email = newsletterEmail.trim().toLowerCase()
    if (!VALID_EMAIL_REGEX.test(email)) {
      setNewsletterError("Please enter a valid email address.")
      newsletterInputRef.current?.focus()
      return
    }

    setNewsletterError(null)
    setNewsletterStatus("loading")

    try {
      const response = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website }),
      })

      if (!response.ok) {
        throw new Error("Newsletter subscribe request failed")
      }
      const subscribed = (await response.json().catch(() => null)) as { lead_event_id?: string } | null

      trackGaEvent("newsletter_subscribe", {
        source: "home_page",
      })
      // Lead only for new subscribers; the server already sent the CAPI copy with this id.
      if (subscribed?.lead_event_id) {
        trackMetaEvent(
          "Lead",
          { content_name: "newsletter_subscribe", content_category: "homepage" },
          { eventId: subscribed.lead_event_id, sendServer: false }
        )
      }
      setNewsletterStatus("success")
      setNewsletterEmail("")
    } catch {
      setNewsletterStatus("idle")
      setNewsletterError("Something went wrong. Please try again.")
    }
  }

  return (
    <div className="min-h-screen bg-warm-50">
      <section id="home-hero" className="relative min-h-[100svh] bg-[#1A1410] md:h-[82svh] md:min-h-[640px] md:max-h-[820px]">
        <div className="pointer-events-none absolute inset-0">
          <HeroVideo />
          <div
            className="absolute inset-0 hidden md:block"
            style={{
              background:
                "linear-gradient(to right, rgba(26,20,16,0.72) 0%, rgba(26,20,16,0.55) 28%, rgba(26,20,16,0.22) 46%, rgba(26,20,16,0) 60%)",
            }}
          />
          <div className="absolute inset-0 bg-[#1A1410]/20 md:hidden" />
          <div className="absolute inset-x-0 top-0 h-[45%] bg-gradient-to-b from-black/70 via-black/35 to-transparent md:h-[42%] md:from-black/55 md:via-black/20" />
          <div className="absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
        </div>

        <div className="relative z-20 min-h-[100svh] pointer-events-none md:h-[82svh] md:min-h-[640px] md:max-h-[820px] md:grid md:grid-rows-[minmax(168px,0.9fr)_auto_minmax(144px,1.1fr)]">
          {/* Headline block. Mobile: headline in the upper third (CTAs are in the bottom stack).
              Desktop: headline, subhead and CTAs as one left-aligned block in the middle grid row,
              a little above the vertical center (row 1 is the nav + 88px minimum, row 3 keeps
              80px+ above the scroll cue). */}
          <div className={`absolute inset-x-0 top-[calc(5rem+10svh+env(safe-area-inset-top,0px))] text-center md:static md:row-start-2 ${pageXClass}`}>
            <div className="mx-auto w-full max-w-6xl md:text-left">
              <div className="mx-auto w-full md:mx-0 md:max-w-[680px]">
                <h1 className="font-serif text-[clamp(22px,5.85vw,44px)] font-medium leading-[1.0] tracking-tight text-[#F5EFE8] md:text-[60px] md:leading-[1.05]">
                  <span className="hero-anim-in hero-delay-150 block">Your Personal Sauna Awaits</span>
                </h1>
                <p className="hero-anim-in hero-delay-600 mx-auto mt-3 text-[16px] leading-[1.6] text-white/85 [text-shadow:0_1px_12px_rgba(0,0,0,0.45)] md:text-white/65 md:[text-shadow:none] md:mx-0 md:mt-6 md:max-w-xl md:text-[18px] md:leading-[1.65]">
                  {isHost
                    ? "Welcome back. Manage your sauna listings, bookings and earnings, or find your next private sauna."
                    : "Private home saunas, booked by the hour. Browse a space near you - or list your own and earn."}
                </p>
                {/* Desktop CTAs sit right under the description so headline, copy and buttons read as one block */}
                <div className="pointer-events-auto mt-8 hidden md:block">
                  <div className="hero-anim-scale hero-delay-750 flex w-auto flex-row flex-nowrap gap-3">
                  {isHost ? (
                    <>
                      <Button asChild className={heroPrimaryCtaClass}>
                        <Link href={hostPrimaryCta.href}>{hostPrimaryCta.label}</Link>
                      </Button>
                      <Button asChild variant="outline" className={heroSecondaryCtaClass}>
                        <Link href="/explore">Browse saunas</Link>
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button asChild className={heroPrimaryCtaClass}>
                        <Link href="/explore">Browse saunas</Link>
                      </Button>
                      <Button asChild variant="outline" className={heroSecondaryCtaClass}>
                        <Link href="/become-a-host">Become a host</Link>
                      </Button>
                    </>
                  )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile bottom stack — CTAs above scroll cue */}
          <div className="absolute inset-x-0 bottom-0 flex flex-col pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:hidden">
            <div className={`${pageXClass} pointer-events-auto pb-[5svh]`}>
              <div className="mx-auto w-full max-w-6xl">
                <div className="mx-auto flex w-full flex-col items-center">
                  <div className="hero-anim-scale hero-delay-750 flex w-full flex-col gap-3.5">
                    {isHost ? (
                      <>
                        <Button asChild className={heroPrimaryCtaClass}>
                          <Link href={hostPrimaryCta.href}>{hostPrimaryCta.label}</Link>
                        </Button>
                        <Button asChild variant="outline" className={heroSecondaryCtaClass}>
                          <Link href="/explore">Browse saunas</Link>
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button asChild className={heroPrimaryCtaClass}>
                          <Link href="/explore">Browse saunas</Link>
                        </Button>
                        <Button asChild variant="outline" className={heroSecondaryCtaClass}>
                          <Link href="/become-a-host">Become a host</Link>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: (document.getElementById("home-hero")?.offsetHeight ?? window.innerHeight) - 72, behavior: "smooth" })}
              aria-label="Scroll to explore saunas"
              className={`z-20 inline-flex items-center justify-center gap-1 self-center pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[12px] tracking-[0.08em] text-white/85 transition-opacity duration-300 pointer-events-auto ${
                showScrollCue ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
            >
              <span>Explore saunas</span>
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Scroll cue — desktop only */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: (document.getElementById("home-hero")?.offsetHeight ?? window.innerHeight) - 72, behavior: "smooth" })}
            aria-label="Scroll to explore saunas"
            className={`absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-20 hidden -translate-x-1/2 flex-col gap-0 text-center transition-opacity duration-300 pointer-events-auto md:bottom-6 md:flex ${
              showScrollCue ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <span className="text-[10px] tracking-[0.2em] text-white/75">EXPLORE SAUNAS</span>
            <span className="hero-scroll-bounce mt-1 text-base" aria-hidden="true">
              ↓
            </span>
          </button>
        </div>
      </section>

      <main className={`mx-auto max-w-6xl space-y-6 py-8 ${pageXClass}`}>
        <section ref={listingsRef} className="space-y-3 pb-10 md:pb-14">
          <h2 className="type-h2 reveal">Wellness spaces near you</h2>
          {!isSaunasOnlyLaunch() ? (
            <div className="flex gap-2 overflow-x-auto pb-1 snap-x-pills">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm ${
                  filter === "all" ? "border-brand-500 bg-brand-100 text-brand-900" : "bg-white text-warm-600"
                }`}
              >
                All
              </button>
              {serviceTypes.map((serviceType) => (
                <button
                  key={serviceType.id}
                  type="button"
                  onClick={() => setFilter(serviceType.id)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-sm ${
                    serviceType.id === filter
                      ? "border-brand-500 bg-brand-100 text-brand-900"
                      : "bg-white text-warm-600"
                  }`}
                >
                  <span className="mr-1">{serviceType.icon}</span>
                  {serviceType.display_name}
                </button>
              ))}
            </div>
          ) : null}
          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {skeletonCards.map((_, index) => (
                <div key={index} className="card-base animate-pulse p-3">
                  <div className="aspect-[4/3] rounded-xl bg-warm-100" />
                  <div className="mt-3 h-4 w-24 rounded bg-warm-100" />
                  <div className="mt-2 h-4 w-3/4 rounded bg-warm-100" />
                  <div className="mt-2 h-4 w-1/2 rounded bg-warm-100" />
                </div>
              ))}
            </div>
          ) : (
            <ListingGrid listings={filteredListings} fromPath="/" />
          )}
        </section>

      </main>

      <section className="bg-[#1A1410] pt-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:py-12">
        <div className={`mx-auto max-w-6xl ${pageXClass}`}>
          {preLaunch ? (
            <div className="grid gap-6 md:grid-cols-2 md:items-center md:gap-12">
              <div>
                <h3 className="mb-2 font-serif text-2xl leading-tight text-[#F5EFE8] md:text-3xl">
                  Be first in when booking opens.
                </h3>
                <p className="text-sm leading-relaxed text-white/65 md:text-base">
                  Private backyard saunas across Seattle, hosted by your neighbors. Get one email the morning
                  booking opens, before the first times fill up.
                </p>
              </div>
              <LaunchNotifyForm
                source="launch_waitlist"
                buttonLabel="Save me a spot"
                finePrint="No unwanted spam. Unsubscribe anytime."
                fullWidth
              />
            </div>
          ) : (
          <div className="grid gap-6 md:grid-cols-2 md:items-center md:gap-12">
          <div>
          <h3 className="mb-2 font-serif text-3xl leading-tight text-[#F5EFE8] md:text-4xl">
            Don&apos;t miss a session
          </h3>
          <p className="text-base leading-relaxed text-white/65">
            New listings near you, helpful hosting tips for hosts, and the occasional exclusive offer, delivered straight to your inbox.
          </p>
          </div>

          {newsletterStatus === "success" ? (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-100/10 px-4 py-3 text-[#D5F3E1]">
              <CheckCircle2 className="size-5 text-emerald-300" />
              <p className="text-sm">You&apos;re in! Check your inbox for a welcome note from us.</p>
            </div>
          ) : (
            <form onSubmit={handleNewsletterSubmit} className="w-full space-y-2">
              {/* Honeypot - hidden from real users, bots will fill this */}
              <input
                type="text"
                id="newsletter-honeypot"
                name="website"
                autoComplete="off"
                tabIndex={-1}
                aria-hidden="true"
                style={{ display: "none" }}
              />
              <div className="flex w-full flex-col items-center gap-3 sm:flex-row sm:items-stretch">
                <div className="w-full flex-1">
                  <input
                    ref={newsletterInputRef}
                    type="email"
                    value={newsletterEmail}
                    onChange={(event) => {
                      setNewsletterEmail(event.target.value)
                      if (newsletterError) setNewsletterError(null)
                    }}
                    placeholder="Enter your email"
                    aria-label="Email for newsletter"
                    disabled={newsletterStatus === "loading"}
                    className="h-[52px] w-full rounded-full border border-white/20 bg-white px-6 text-base text-[#1A1410] outline-none placeholder:text-[#8E8176] focus:border-[#C75B3A] disabled:cursor-not-allowed disabled:opacity-70 md:h-14"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={newsletterStatus === "loading"}
                  className={`${newsletterButtonClass} sm:w-auto`}
                >
                  {newsletterStatus === "loading" ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="size-4 animate-spin" />
                      Joining...
                    </span>
                  ) : (
                    "Join the Ritual"
                  )}
                </Button>
              </div>
              {newsletterError ? (
                <p className="mt-3 px-1 text-sm text-[#F1B8A8]">{newsletterError}</p>
              ) : (
                <p className="mt-3 px-1 text-xs text-white/50">Occasional emails only. No spam.</p>
              )}
            </form>
          )}
          </div>
          )}
        </div>
      </section>
    </div>
  )
}
