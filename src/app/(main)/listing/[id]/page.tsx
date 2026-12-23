import { resolveHouseRules } from "@/lib/constants/default-house-rules"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { normalizePhotoUrls, normalizeSubRatings } from "@/lib/reviews"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  PUBLIC_PROFILE_COLUMNS,
  PUBLIC_PROFILE_NAME_AVATAR_COLUMNS,
  PUBLIC_PROFILES_TABLE,
} from "@/lib/supabase/public-profiles"
import type { PricingTiers } from "@/lib/pricing"
import { effectiveMinNoticeHours } from "@/lib/bookings/min-notice"
import { roundUpTo30 } from "@/lib/slots"
import { getServiceTypes } from "@/lib/supabase/queries"
import { createClient } from "@/lib/supabase/server"

import {
  LISTING_DETAIL_PHOTO_QUALITY,
  LISTING_MOBILE_HERO_WIDTH,
  listingPhotoThumbnailUrl,
} from "@/lib/listings/thumbnail-url"

import { ListingDetailClient } from "./listing-detail-client"

export const revalidate = 60

type Params = {
  id: string
}

type ReviewRecord = {
  id: string
  rating_overall: number
  rating_cleanliness: number | null
  rating_accuracy: number | null
  rating_communication: number | null
  rating_value: number | null
  comment: string | null
  photo_urls: string[]
  host_response: string | null
  host_responded_at: string | null
  created_at: string | null
  profile: {
    full_name: string | null
    avatar_url: string | null
  } | null
  recommended: boolean | null
}

type BlackoutDateRecord = {
  blackout_date: string
}

type HostProfileRow = {
  id?: string | null
  full_name?: string | null
  avatar_url?: string | null
  host_since?: string | null
  response_rate?: number | null
  response_time_hours?: number | null
  bio?: string | null
  average_rating?: number | null
  total_reviews?: number | null
  id_verified?: boolean | null
}

async function getHostProfile(
  admin: ReturnType<typeof createAdminClient>,
  hostId: string
): Promise<HostProfileRow | null> {
  const selectableColumns = PUBLIC_PROFILE_COLUMNS.split(", ").slice()

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data, error } = await admin
      .from(PUBLIC_PROFILES_TABLE)
      .select(selectableColumns.join(", "))
      .eq("id", hostId)
      .maybeSingle()

    if (!error) return data as HostProfileRow | null

    const missingColumnMatch = error.message.match(/column\s+public_profiles\.([a-z_]+)\s+does not exist/i)
    const missingColumn = missingColumnMatch?.[1] ?? error.message.match(/column\s+([a-z_]+)\s+does not exist/i)?.[1]
    if (!missingColumn || !selectableColumns.includes(missingColumn)) {
      return null
    }

    const index = selectableColumns.indexOf(missingColumn)
    selectableColumns.splice(index, 1)
    if (!selectableColumns.length) return null
  }

  return null
}

async function fetchListingById(id: string) {
  const admin = createAdminClient()
  const { data: listing } = await admin
    .from("listings")
    .select(
      "id, title, description, city, state, location_city, location_state, service_type, price_solo, fixed_session_price, session_type, is_active, listing_photos(url, order_index)"
    )
    .eq("id", id)
    .eq("is_deleted", false)
    .single()

  return listing
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>
}): Promise<Metadata> {
  const { id } = await params
  const listing = await fetchListingById(id)
  if (!listing) return { title: "Listing Not Found | thrml" }
  // Listings that aren't live yet only open as a private preview; don't expose details or index them.
  if (!listing.is_active) return { title: "Listing preview | thrml", robots: { index: false, follow: false } }

  const price =
    listing.session_type === "fixed_session"
      ? Number(listing.fixed_session_price ?? 0)
      : Number(listing.price_solo ?? 0)
  const firstPhoto = Array.isArray(listing.listing_photos)
    ? [...listing.listing_photos].sort((a, b) => (a.order_index ?? 999) - (b.order_index ?? 999))[0]
    : undefined
  // Legacy rows keep city/state empty and store location in location_city/location_state.
  const city = trimStr(listing.city) || trimStr(listing.location_city)
  const state = trimStr(listing.state) || trimStr(listing.location_state)
  const place = [city, state].filter(Boolean).join(", ")
  const listingTitle = listing.title ?? "thrml Wellness Space"
  const title = place ? `${listingTitle} | ${place}` : listingTitle
  const normalizedServiceType = (listing.service_type ?? "wellness_space").replace(/_/g, " ")
  const description = `Book ${listing.title ?? "this space"}, a private ${normalizedServiceType}${
    place ? ` in ${place}` : ""
  }. From $${price}. Instant access.`

  return {
    title,
    description,
    alternates: {
      canonical: `https://usethrml.com/listings/${id}`,
    },
    openGraph: {
      title,
      description,
      url: `https://usethrml.com/listings/${id}`,
      images:
        firstPhoto?.url
          ? [
              {
                url: firstPhoto.url,
                width: 1200,
                height: 800,
                alt: listing.title ?? "thrml listing",
              },
            ]
          : undefined,
      type: "website",
    },
  }
}

function toStringArray(value: unknown, fallback: string[]) {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string")
  }
  return fallback
}

function fallbackPhoto(index: number) {
  return `https://images.unsplash.com/photo-1518609878373-06d740f60d8b?auto=format&fit=crop&w=1200&q=80&sig=${index}`
}

function mapLegacyReviewsTableRows(
  reviewRows: Record<string, unknown>[],
  reviewerMap: Map<string, { full_name: string | null; avatar_url: string | null }>
): ReviewRecord[] {
  return reviewRows.map((row) => {
    const metadata =
      typeof row.metadata === "object" && row.metadata ? (row.metadata as Record<string, unknown>) : {}
    const recommendedRaw = metadata.recommended
    const reviewerId = typeof row.reviewer_id === "string" ? row.reviewer_id : null
    const reviewerProfile = reviewerId ? reviewerMap.get(reviewerId) : null
    return {
      id: typeof row.id === "string" ? row.id : "",
      rating_overall: Number(row.rating_overall ?? 0),
      rating_cleanliness: Number.isFinite(Number(row.rating_cleanliness))
        ? Number(row.rating_cleanliness)
        : null,
      rating_accuracy: Number.isFinite(Number(row.rating_accuracy)) ? Number(row.rating_accuracy) : null,
      rating_communication: Number.isFinite(Number(row.rating_communication))
        ? Number(row.rating_communication)
        : null,
      rating_value: Number.isFinite(Number(row.rating_value)) ? Number(row.rating_value) : null,
      comment: typeof row.comment === "string" ? row.comment : null,
      photo_urls: normalizePhotoUrls(row.photo_urls),
      host_response: typeof row.host_response === "string" ? row.host_response : null,
      host_responded_at: typeof row.host_responded_at === "string" ? row.host_responded_at : null,
      created_at: typeof row.created_at === "string" ? row.created_at : null,
      profile: reviewerProfile
        ? {
            full_name: reviewerProfile.full_name ?? "Guest",
            avatar_url: reviewerProfile.avatar_url ?? null,
          }
        : {
            full_name: "Guest",
            avatar_url: null,
          },
      recommended:
        typeof recommendedRaw === "boolean"
          ? recommendedRaw
          : recommendedRaw === "true"
            ? true
            : recommendedRaw === "false"
              ? false
              : null,
    }
  })
}

async function mapListingReviewsToRecords(
  admin: ReturnType<typeof createAdminClient>,
  reviewRows: Record<string, unknown>[]
): Promise<ReviewRecord[]> {
  const guestIds = Array.from(
    new Set(
      reviewRows
        .map((review) => (typeof review.guest_id === "string" ? review.guest_id : null))
        .filter((value): value is string => Boolean(value))
    )
  )
  const { data: guestProfiles } = guestIds.length
    ? await admin.from(PUBLIC_PROFILES_TABLE).select(PUBLIC_PROFILE_NAME_AVATAR_COLUMNS).in("id", guestIds)
    : { data: [] as Array<{ id?: string; full_name?: string | null; avatar_url?: string | null }> }
  const guestProfileById = new Map(
    (guestProfiles ?? []).map((row) => [typeof row.id === "string" ? row.id : "", row])
  )

  return reviewRows.map((review) => {
      const reviewId = typeof review.id === "string" ? review.id : ""
      const subRatings = normalizeSubRatings(
        review.sub_ratings ??
          (typeof review.metadata === "object" && review.metadata
            ? (review.metadata as Record<string, unknown>).sub_ratings
            : {})
      )
      const metadata =
        typeof review.metadata === "object" && review.metadata
          ? (review.metadata as Record<string, unknown>)
          : {}
      const guestId = typeof review.guest_id === "string" ? review.guest_id : null
      const guestProfile = guestId ? guestProfileById.get(guestId) : null

      const recommendedRaw = metadata.recommend
      return {
        id: reviewId,
        rating_overall: Number(review.rating_overall ?? review.rating ?? 0),
        rating_cleanliness: subRatings.cleanliness ?? null,
        rating_accuracy: subRatings.accuracy ?? null,
        rating_communication: subRatings.communication ?? null,
        rating_value: subRatings.value ?? null,
        comment: typeof review.comment === "string" ? review.comment : null,
        photo_urls: normalizePhotoUrls(
          review.photo_urls ??
            (typeof review.metadata === "object" && review.metadata
              ? (review.metadata as Record<string, unknown>).photo_urls
              : [])
        ),
        host_response: typeof review.host_response === "string" ? review.host_response : null,
        host_responded_at:
          typeof review.host_responded_at === "string" ? review.host_responded_at : null,
        created_at: typeof review.created_at === "string" ? review.created_at : null,
        profile: {
          full_name: guestProfile?.full_name ?? "Guest",
          avatar_url: guestProfile?.avatar_url ?? null,
        },
        recommended:
          typeof recommendedRaw === "boolean"
            ? recommendedRaw
            : recommendedRaw === "true"
              ? true
              : recommendedRaw === "false"
                ? false
                : null,
      }
    })
}

function trimStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/** Prefer city/state/country once each; avoids "Pasadena, CA, US, Pasadena, CA" when legacy + geo columns match. */
function buildListingLocationLabel(listing: {
  city?: unknown
  state?: unknown
  country?: unknown
  location_city?: unknown
  location_state?: unknown
  location?: unknown
  location_address?: unknown
}): string {
  const city = trimStr(listing.city) || trimStr(listing.location_city)
  const state = trimStr(listing.state) || trimStr(listing.location_state)
  const country = trimStr(listing.country)

  const segments: string[] = []
  const seen = new Set<string>()
  for (const part of [city, state, country]) {
    if (!part) continue
    const key = part.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    segments.push(part)
  }

  if (segments.length > 0) {
    return segments.join(", ")
  }

  // Never fall back to the street address: it is private until a guest books.
  return "Location provided after booking"
}

export default async function ListingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<Params>
  searchParams: Promise<{ from?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const backToResultsPath =
    typeof query.from === "string" && query.from.startsWith("/explore") ? query.from : null
  const admin = createAdminClient()

  const [{ data: listing, error }, { data: availabilityRows }] = await Promise.all([
    admin
      .from("listings")
      .select(
        "id, host_id, title, description, service_type, sauna_type, is_active, approval_status, location_city, location_state, city, state, country, capacity, price_solo, fixed_session_price, price_2, price_3, price_4plus, min_duration_override_minutes, max_duration_override_minutes, fixed_session_minutes, service_attributes, service_duration_min, service_duration_max, service_duration_unit, amenities, house_rules, cancellation_policy, min_notice_hours, availability, listing_photos(url, order_index), listing_blackout_dates(blackout_date)"
      )
      .eq("id", id)
      .eq("is_deleted", false)
      .single(),
    admin
      .from("availability")
      .select("day_of_week, start_time, end_time, is_available")
      .eq("listing_id", id)
      .order("day_of_week", { ascending: true }),
  ])

  if (error || !listing) {
    notFound()
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const isHost = Boolean(user?.id && listing.host_id && user.id === listing.host_id)

  // Listings that aren't live (pending review, paused) are hidden from guests, but the
  // listing's host and admins can open them as a preview, e.g. from the admin review queue.
  let isPreview = false
  if (!listing.is_active) {
    let isAdminViewer = false
    if (user?.id && !isHost) {
      const { data: viewerProfile } = await admin
        .from("profiles")
        .select("is_admin")
        .eq("id", user.id)
        .maybeSingle()
      isAdminViewer = viewerProfile?.is_admin === true
    }
    if (!isHost && !isAdminViewer) notFound()
    isPreview = true
  }

  const serviceTypes = await getServiceTypes()
  const serviceTypeId =
    typeof listing.service_type === "string" ? listing.service_type : "sauna"
  const serviceType = serviceTypes.find((item) => item.id === serviceTypeId) ?? serviceTypes[0]
  const { data: serviceTypeConstraints } = await admin
    .from("service_types")
    .select("min_duration_minutes, max_duration_minutes, duration_increment_minutes, session_type")
    .eq("id", serviceTypeId)
    .maybeSingle()

  const rawIncrementMins = Number(
    serviceType?.booking_model === "fixed_session"
      ? listing.fixed_session_minutes ??
          listing.min_duration_override_minutes ??
          serviceTypeConstraints?.min_duration_minutes ??
          30
      : listing.min_duration_override_minutes ?? serviceTypeConstraints?.min_duration_minutes ?? 30
  )
  const bookingBlockMins = Math.max(30, roundUpTo30(Number.isFinite(rawIncrementMins) ? rawIncrementMins : 30))
  const minMins = bookingBlockMins
  const maxMins =
    serviceType?.booking_model === "fixed_session"
      ? bookingBlockMins
      : Math.max(
          bookingBlockMins,
          Number(
            listing.max_duration_override_minutes ?? serviceTypeConstraints?.max_duration_minutes ?? 180
          )
        )
  const increment = 30
  const sessionTypeConstraint =
    serviceTypeConstraints?.session_type === "fixed_session" || serviceTypeConstraints?.session_type === "hourly"
      ? serviceTypeConstraints.session_type
      : serviceType?.booking_model ?? "hourly"

  const hostProfile = listing.host_id ? await getHostProfile(admin, listing.host_id) : null

  const { data: hostStripeById } = listing.host_id
    ? await admin
        .from("profiles")
        .select("stripe_account_id, stripe_payouts_enabled")
        .eq("id", listing.host_id)
        .maybeSingle()
    : { data: null as null }
  const { data: hostStripeByUserId } =
    listing.host_id && !hostStripeById
      ? await admin
          .from("profiles")
          .select("stripe_account_id, stripe_payouts_enabled")
          .eq("user_id", listing.host_id)
          .maybeSingle()
      : { data: null as null }
  const hostStripeProfile = hostStripeById ?? hostStripeByUserId
  const host = hostStripeProfile
  const isMockHost = host?.stripe_account_id?.startsWith("acct_mock_") // TODO(pre-launch): isMockHost bypass - allows booking flow for test hosts without real Stripe. Remove when Stripe goes live.

  const [{ data: ratingsRow, error: ratingsError }, reviewsResult, listingReviewsResult] = await Promise.all([
    admin.from("listing_ratings").select("avg_overall, review_count").eq("listing_id", id).maybeSingle(),
    admin
      .from("reviews")
      .select(
        "id, reviewer_id, rating_overall, rating_cleanliness, rating_accuracy, rating_communication, rating_value, comment, photo_urls, host_response, host_responded_at, created_at"
      )
      .eq("listing_id", id)
      .eq("is_published", true)
      .order("created_at", { ascending: false }),
    admin
      .from("listing_reviews")
      .select(
        "id, guest_id, rating, rating_overall, comment, photo_urls, host_response, host_responded_at, created_at, sub_ratings, metadata"
      )
      .eq("listing_id", id)
      .eq("is_published", true)
      .order("created_at", { ascending: false }),
  ])

  const listingReviewsRows = (listingReviewsResult.data ?? []) as Record<string, unknown>[]
  const legacyReviewsRows = (reviewsResult.data ?? []) as Record<string, unknown>[]

  let reviews: ReviewRecord[] = []
  if (listingReviewsRows.length > 0) {
    reviews = await mapListingReviewsToRecords(admin, listingReviewsRows)
  } else if (!reviewsResult.error && legacyReviewsRows.length > 0) {
    const reviewerIds = Array.from(
      new Set(
        legacyReviewsRows
          .map((row) => (typeof row.reviewer_id === "string" ? row.reviewer_id : null))
          .filter((value): value is string => Boolean(value))
      )
    )
    const { data: reviewerProfiles } = reviewerIds.length
      ? await admin.from(PUBLIC_PROFILES_TABLE).select(PUBLIC_PROFILE_NAME_AVATAR_COLUMNS).in("id", reviewerIds)
      : { data: [] as Array<{ id?: string; full_name?: string | null; avatar_url?: string | null }> }
    const reviewerMap = new Map(
      (reviewerProfiles ?? [])
        .filter((row) => typeof row.id === "string")
        .map((row) => [
          row.id as string,
          {
            full_name: typeof row.full_name === "string" ? row.full_name : null,
            avatar_url: typeof row.avatar_url === "string" ? row.avatar_url : null,
          },
        ])
    )
    reviews = mapLegacyReviewsTableRows(legacyReviewsRows, reviewerMap)
  } else if (!reviewsResult.error) {
    reviews = []
  } else {
    reviews = await mapListingReviewsToRecords(admin, listingReviewsRows)
  }

  const ratingsFromRow = {
    avg_overall: Number((ratingsRow as Record<string, unknown> | null)?.avg_overall ?? 0),
    review_count: Number((ratingsRow as Record<string, unknown> | null)?.review_count ?? 0),
  }
  let displayRatings = ratingsFromRow
  if ((ratingsError || displayRatings.review_count === 0) && reviews.length > 0) {
    const sum = reviews.reduce((acc, r) => acc + r.rating_overall, 0)
    displayRatings = {
      avg_overall: Math.round((sum / reviews.length + Number.EPSILON) * 100) / 100,
      review_count: reviews.length,
    }
  }

  const photos =
    (listing.listing_photos ?? [])
      .slice()
      .sort((a: { order_index?: number }, b: { order_index?: number }) => (a.order_index ?? 999) - (b.order_index ?? 999))
      .filter((photo: { url?: string }) => Boolean(photo.url))
      .map((photo: { url: string; order_index?: number | null }) => ({
        url: photo.url,
        order_index: photo.order_index ?? null,
      })) || []

  const safePhotos = photos.length
    ? photos
    : [0, 1, 2, 3, 4].map((index) => ({ url: fallbackPhoto(index), order_index: index }))

  const locationLabel = buildListingLocationLabel(listing)

  const pricing: PricingTiers = {
    price_solo: Number(listing.price_solo ?? 0),
    price_2: listing.price_2 ? Number(listing.price_2) : undefined,
    price_3: listing.price_3 ? Number(listing.price_3) : undefined,
    price_4plus: listing.price_4plus ? Number(listing.price_4plus) : undefined,
  }
  const listingAvailability = Array.isArray(listing.availability)
    ? (listing.availability as unknown[])
    : []
  const fallbackAvailability = (availabilityRows ?? []).map((row) => ({
    day_of_week: Number(row.day_of_week ?? 0),
    start_time: typeof row.start_time === "string" ? row.start_time : "08:00:00",
    end_time: typeof row.end_time === "string" ? row.end_time : "20:00:00",
    is_available: row.is_available !== false,
  }))
  const availabilityPayload = listingAvailability.length
    ? listingAvailability
    : fallbackAvailability
  const blackoutDates = Array.isArray(listing.listing_blackout_dates)
    ? (listing.listing_blackout_dates as BlackoutDateRecord[])
        .map((row) => row.blackout_date)
        .filter((value): value is string => typeof value === "string" && value.length > 0)
    : []

  const lowestPrice =
    sessionTypeConstraint === "fixed_session"
      ? Number(listing.fixed_session_price ?? listing.price_solo ?? 0)
      : Number(listing.price_solo ?? 0)
  const serviceTypeLabel = (listing.service_type ?? "wellness").replace(/_/g, " ")
  const listingSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Service",
        "@id": `https://usethrml.com/listings/${listing.id}`,
        name: listing.title,
        description:
          listing.description ??
          `Book a private ${serviceTypeLabel} session in ${listing.city ?? "your city"}.`,
        url: `https://usethrml.com/listings/${listing.id}`,
        image: safePhotos[0]?.url ?? "https://usethrml.com/og-image.png",
        provider: {
          "@type": "LocalBusiness",
          name: "thrml",
          url: "https://usethrml.com",
        },
        areaServed: {
          "@type": "City",
          name: listing.city ?? "Seattle",
        },
        offers: {
          "@type": "Offer",
          priceCurrency: "USD",
          price: lowestPrice,
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            priceCurrency: "USD",
            price: lowestPrice,
            unitText: sessionTypeConstraint === "fixed_session" ? "SESSION" : "HOUR",
          },
          availability: "https://schema.org/InStock",
          seller: {
            "@type": "LocalBusiness",
            name: "thrml",
            url: "https://usethrml.com",
          },
        },
        ...(displayRatings.avg_overall > 0 && displayRatings.review_count > 0
          ? {
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: displayRatings.avg_overall,
                reviewCount: displayRatings.review_count,
                bestRating: 5,
                worstRating: 1,
              },
            }
          : {}),
      },
    ],
  }

  // Start the mobile hero download from the HTML head instead of waiting for CSS/JS.
  // URL must match the <img> in the mobile carousel exactly.
  const mobileHeroUrl = listingPhotoThumbnailUrl(safePhotos[0]?.url, {
    width: LISTING_MOBILE_HERO_WIDTH,
    quality: LISTING_DETAIL_PHOTO_QUALITY,
  })

  return (
    <>
      {mobileHeroUrl ? (
        <link rel="preload" as="image" href={mobileHeroUrl} media="(max-width: 767px)" fetchPriority="high" />
      ) : null}
      {isPreview ? (
        <div className="sticky top-0 z-40 border-b border-[#E7D9C8] bg-[#FFF4E8] px-4 py-2 text-center text-sm text-[#7A4A23]">
          Preview: this listing isn&apos;t live yet{listing.approval_status === "pending" ? " (pending review)" : ""}. Guests can&apos;t see or book it.
        </div>
      ) : (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(listingSchema) }}
        />
      )}
      <ListingDetailClient
        id={listing.id}
        title={listing.title ?? "thrml Wellness Listing"}
        locationLabel={locationLabel}
        city={typeof listing.city === "string" ? listing.city : null}
        state={typeof listing.state === "string" ? listing.state : null}
        serviceTypeId={serviceTypeId}
        serviceTypeName={serviceType?.display_name ?? "Sauna"}
        serviceTypeIcon={serviceType?.icon ?? "🔥"}
        bookingModel={serviceType?.booking_model ?? "hourly"}
        healthDisclaimer={serviceType?.health_disclaimer ?? null}
        saunaType={listing.sauna_type ?? null}
        capacity={listing.capacity ? Number(listing.capacity) : null}
        description={listing.description ?? null}
        serviceAttributes={
          typeof listing.service_attributes === "object" && listing.service_attributes
            ? (listing.service_attributes as Record<string, unknown>)
            : {}
        }
        serviceDurationMin={
          typeof listing.service_duration_min === "number" ? Number(listing.service_duration_min) : null
        }
        serviceDurationMax={
          typeof listing.service_duration_max === "number" ? Number(listing.service_duration_max) : null
        }
        serviceDurationUnit={listing.service_duration_unit === "hours" ? "hours" : "minutes"}
        amenities={toStringArray(listing.amenities, [])}
        houseRules={resolveHouseRules(listing.house_rules).rules}
        host={
          hostProfile
            ? {
                id: typeof hostProfile.id === "string" ? hostProfile.id : listing.host_id,
                full_name: hostProfile.full_name ?? null,
                avatar_url: hostProfile.avatar_url ?? null,
                is_superhost: null,
                created_at: hostProfile.host_since ?? null,
                response_rate:
                  typeof hostProfile.response_rate === "number"
                    ? Number(hostProfile.response_rate)
                    : null,
                response_time:
                  typeof hostProfile.response_time_hours === "number"
                    ? `${hostProfile.response_time_hours}h`
                    : null,
                response_time_hours:
                  typeof hostProfile.response_time_hours === "number"
                    ? Number(hostProfile.response_time_hours)
                    : null,
                bio: typeof hostProfile.bio === "string" ? hostProfile.bio : null,
                average_rating:
                  typeof hostProfile.average_rating === "number" && Number.isFinite(hostProfile.average_rating)
                    ? Number(hostProfile.average_rating)
                    : null,
                total_reviews:
                  typeof hostProfile.total_reviews === "number" && Number.isFinite(hostProfile.total_reviews)
                    ? Number(hostProfile.total_reviews)
                    : 0,
                id_verified: Boolean(hostProfile.id_verified),
              }
            : null
        }
        photos={safePhotos}
        reviews={reviews}
        ratings={displayRatings}
        isHostView={Boolean(isHost)}
        pricing={pricing}
        availability={availabilityPayload}
        blackoutDates={blackoutDates}
        durationConstraints={{
          minMins: Number.isFinite(minMins) ? minMins : 30,
          maxMins: Number.isFinite(maxMins) ? maxMins : 180,
          increment: Number.isFinite(increment) ? increment : 30,
          sessionType: sessionTypeConstraint,
        }}
        canReserve={Boolean(listing.is_active)}
        hostPayoutsReady={Boolean(isMockHost || (host?.stripe_account_id && host?.stripe_payouts_enabled))}
        cancellationPolicy={typeof listing.cancellation_policy === "string" ? listing.cancellation_policy : null}
        minNoticeHours={effectiveMinNoticeHours(listing.min_notice_hours)}
        backToResultsPath={backToResultsPath}
      />
    </>
  )
}
