import { after, NextRequest, NextResponse } from "next/server"

import { assertHostInsuranceAttested } from "@/lib/host/insurance-attestation"
import { guestBookingsOpen } from "@/lib/host/host-funnel"
import { promoteProfileToHost } from "@/lib/host/promote-host-profile"
import {
  fireHostListingCapiEvents,
  newListingMetaEventIds,
} from "@/lib/meta/host-acquisition-events"
import { assertPublishableListingCopy } from "@/lib/listings/host-claim-policy"
import { insertListingWithColumnFallback } from "@/lib/listings/insert-listing"
import {
  listingPayloadCoerceKeySummary,
  normalizeListingInsertPayload,
  sanitizeHouseRulesForListing,
} from "@/lib/listings/normalize-listing-insert-payload"
import { pickListingInsertPayload } from "@/lib/listings/pick-listing-insert-payload"
import { rateLimit } from "@/lib/rate-limit"
import { sanitizeText } from "@/lib/sanitize"
import { createAdminClient } from "@/lib/supabase/admin"
import { sendAdminListingPendingEmail } from "@/lib/emails/host-applications"
import { fetchHostFunnelSettings, normalizeApprovalStatus } from "@/lib/host/listing-approval"
import { createClient } from "@/lib/supabase/server"
import { restrictedResponseIfBanned, closingResponse } from "@/lib/account-restrictions"

function errorFromUnknown(err: unknown): { message: string; code: string | null } {
  if (err && typeof err === "object") {
    const record = err as { message?: unknown; code?: unknown }
    return {
      message: typeof record.message === "string" ? record.message : "Internal server error",
      code: typeof record.code === "string" ? record.code : null,
    }
  }
  if (typeof err === "string") {
    return { message: err, code: null }
  }
  return { message: "Internal server error", code: null }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> | null = null

  try {
    const limited = await rateLimit(request, {
      maxRequests: 20,
      windowMs: 60 * 60 * 1000,
      identifier: "listings-create",
    })
    if (limited) return limited

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const restricted = await restrictedResponseIfBanned(user.id)
    if (restricted) return restricted
    const closing = await closingResponse(user.id)
    if (closing) return closing

    body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid listing payload." }, { status: 400 })
    }

    const title = typeof body.title === "string" ? sanitizeText(body.title) : ""
    const description = typeof body.description === "string" ? sanitizeText(body.description) : ""

    if (title.length < 6) {
      return NextResponse.json({ error: "Title must be at least 6 characters." }, { status: 400 })
    }
    if (description.length < 100) {
      return NextResponse.json({ error: "Description must be at least 100 characters." }, { status: 400 })
    }

    const claimCheck = assertPublishableListingCopy({ title, description })
    if (!claimCheck.ok) {
      return NextResponse.json({ error: claimCheck.error }, { status: 400 })
    }

    const attestationCheck = await assertHostInsuranceAttested(supabase, user.id)
    if (!attestationCheck.ok) {
      return NextResponse.json({ error: attestationCheck.error }, { status: 400 })
    }

    const listingPayload = pickListingInsertPayload(
      normalizeListingInsertPayload({
        ...body,
        host_id: user.id,
        title,
        description,
        house_rules: sanitizeHouseRulesForListing(body.house_rules),
        is_active: true,
        is_draft: false,
      })
    )

    const admin = createAdminClient()
    const { data, error, code } = await insertListingWithColumnFallback(admin, listingPayload)
    if (!data) {
      console.error("[POST /api/listings] insert failed", {
        userId: user.id,
        error,
        code,
        payloadKeys: Object.keys(listingPayload),
      })
      return NextResponse.json(
        { error: error ?? "Failed to create listing.", code: code ?? null },
        { status: 500 }
      )
    }

    const { count } = await admin
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("host_id", user.id)

    // Founding-host phase: new listings wait for approval (DB trigger keeps them inactive).
    const funnel = await fetchHostFunnelSettings(admin).catch(() => null)
    const { data: approvalRow } = await admin
      .from("listings")
      .select("approval_status")
      .eq("id", data.id)
      .maybeSingle()
    const pendingReview = normalizeApprovalStatus(approvalRow?.approval_status) === "pending"

    const isFirstListing = count === 1
    const metaIds = newListingMetaEventIds(isFirstListing)
    const eventSourceUrl =
      request.headers.get("referer") ?? "https://usethrml.com/dashboard/host/new"

    // Run after the response, but tracked by the platform so they aren't dropped mid-flight.
    const headers = request.headers
    after(async () => {
      await promoteProfileToHost(admin, user.id).catch((err) => {
        console.error("[POST /api/listings] promote host profile failed", err)
      })
      if (pendingReview) {
        await sendAdminListingPendingEmail({
          listingId: data.id,
          title,
          hostEmail: user.email ?? null,
        }).catch((err) => console.error("[POST /api/listings] pending alert failed", err))
      }
      // Founding host program: hosts who publish before guest launch claim a spot while any remain.
      // While listings need approval, founding status is granted when an admin approves instead.
      if (!guestBookingsOpen() && !funnel?.requireListingApproval) {
        const { error: claimError } = await admin.rpc("claim_founding_host", { p_host: user.id })
        if (claimError) {
          console.error("[POST /api/listings] claim_founding_host failed", claimError.message)
        }
      }
      await fireHostListingCapiEvents(admin, user, {
        listingId: data.id,
        headers,
        eventSourceUrl,
        fbp: request.cookies.get("_fbp")?.value,
        fbc: request.cookies.get("_fbc")?.value,
        hostListingCreatedEventId: metaIds.host_listing_created_event_id,
        hostFirstListingCreatedEventId: metaIds.host_first_listing_created_event_id,
        isFirstListing,
      }).catch((err) => {
        console.error("[POST /api/listings] host listing CAPI failed", err)
      })
    })

    return NextResponse.json({
      listingId: data.id,
      pendingReview,
      meta: {
        host_listing_created_event_id: metaIds.host_listing_created_event_id,
        host_first_listing_created_event_id: metaIds.host_first_listing_created_event_id,
        is_first_listing: isFirstListing,
      },
    })
  } catch (err) {
    const { message, code } = errorFromUnknown(err)
    console.error("[POST /api/listings] failed", {
      message,
      code,
      stack: err instanceof Error ? err.stack?.split("\n").slice(0, 5) : undefined,
      payloadKeys: Object.keys(body ?? {}),
      payloadCoerceTypes: listingPayloadCoerceKeySummary(body),
    })
    return NextResponse.json({ error: message, code }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, {
    maxRequests: 60,
    windowMs: 60 * 1000,
    identifier: "listings",
  })
  if (limited) return limited

  const supabase = await createClient()
  /** Card-oriented fields only: no description, host_id, or extra pricing tiers — keeps payload small. */
  const { data, error } = await supabase
    .from("listings")
    .select(
      "id, title, service_type, session_type, is_featured, fixed_session_price, price_solo, location_city, location_state, city, state, country, lat, lng, created_at, listing_photos(url, order_index), listing_ratings(avg_overall, review_count)"
    )
    .eq("is_active", true)
    .eq("is_deleted", false)
    .eq("is_draft", false)
    .order("is_featured", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(250)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const listings = (data ?? []).map((listing: Record<string, unknown>) => {
    const city =
      typeof listing.city === "string"
        ? listing.city
        : typeof listing.location_city === "string"
          ? listing.location_city
          : ""
    const state =
      typeof listing.state === "string"
        ? listing.state
        : typeof listing.location_state === "string"
          ? listing.location_state
          : ""
    const country = typeof listing.country === "string" ? listing.country : ""
    const parts = [city, state, country].filter((part) => part.length > 0)
    const derivedLocation = parts.join(", ")
    const fallbackLocation =
      "Location available after booking"

    return {
      ...listing,
      service_type: typeof listing.service_type === "string" ? listing.service_type : "sauna",
      location: derivedLocation || fallbackLocation,
    }
  })

  return NextResponse.json(
    { listings },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    }
  )
}
