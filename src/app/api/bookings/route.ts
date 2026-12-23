import { resolveHouseRules } from "@/lib/constants/default-house-rules"
import { NextRequest, NextResponse } from "next/server"

import { shouldMarkBookingCompleted } from "@/lib/booking-session"
import { requireAuth } from "@/lib/auth-check"
import { rateLimit } from "@/lib/rate-limit"
import { loadPendingRescheduleRequests } from "@/lib/bookings/reschedule-requests"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  PUBLIC_PROFILE_NAME_AVATAR_COLUMNS,
  PUBLIC_PROFILES_TABLE,
} from "@/lib/supabase/public-profiles"

type BookingRow = Record<string, unknown>
const LISTING_SAFE_FIELDS =
  "id, title, service_type, sauna_type, location, location_address, city, state, location_city, location_state, country, lat, lng, access_type, access_instructions, access_code_send_timing, onsite_contact_name, onsite_contact_phone, house_rules, house_rules_custom"
const LISTING_SAFE_FIELDS_FALLBACK =
  "id, title, service_type, sauna_type, location, location_address, city, state, location_city, location_state, country, lat, lng"
const BOOKING_SELECT_CANDIDATES = [
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, access_code_sent_at, waiver_version, waiver_accepted_at, refund_amount, refund_status, refunded_amount, refunded_at, review_submitted, confirmation_deadline, host_decline_reason, host_actioned_at, created_at, updated_at",
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, access_code_sent_at, refund_amount, refund_status, refunded_amount, refunded_at, review_submitted, confirmation_deadline, host_decline_reason, host_actioned_at, created_at, updated_at",
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, access_code_sent_at, refund_amount, refund_status, review_submitted, confirmation_deadline, host_decline_reason, host_actioned_at, created_at, updated_at",
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, access_code_sent_at, confirmation_deadline, host_decline_reason, host_actioned_at, created_at, updated_at",
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, access_code_sent_at, created_at, updated_at",
  "id, listing_id, host_id, guest_id, session_date, start_time, end_time, duration_hours, guest_count, status, subtotal, service_fee, total_charged, price_per_person, access_code, created_at, updated_at",
] as const

function isMissingColumnError(message: string) {
  const normalized = message.toLowerCase()
  return (
    (normalized.includes("column") && normalized.includes("does not exist")) ||
    (normalized.includes("could not find") &&
      normalized.includes("column") &&
      normalized.includes("schema cache"))
  )
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, {
    maxRequests: 20,
    windowMs: 60 * 1000,
    identifier: "bookings",
  })
  if (limited) return limited

  const { error: authError, session, supabase } = await requireAuth()
  if (authError || !session || !supabase) {
    return authError ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const loadBookings = async () => {
    let lastError: string | null = null

    for (const select of BOOKING_SELECT_CANDIDATES) {
      const attempt = await supabase
        .from("bookings")
        .select(select as string)
        .eq("guest_id", session.user.id)
        .order("session_date", { ascending: true })

      if (!attempt.error) {
        return { data: (attempt.data ?? []) as unknown as BookingRow[], error: null as string | null }
      }

      lastError = attempt.error.message
      if (!isMissingColumnError(attempt.error.message)) {
        return { data: [] as BookingRow[], error: attempt.error.message }
      }
    }

    return { data: [] as BookingRow[], error: lastError ?? "Unable to load bookings." }
  }

  const { data: bookingRows, error } = await loadBookings()
  if (error) return NextResponse.json({ error }, { status: 500 })
  let bookings = bookingRows as BookingRow[]

  // Checkouts the guest never paid for are cancelled by the expire-booked-slots cron. They were
  // never bookings from the guest's point of view, so leave them out of the list entirely.
  {
    const { data: abandoned } = await createAdminClient()
      .from("bookings")
      .select("id")
      .eq("guest_id", session.user.id)
      .eq("status", "cancelled")
      .eq("cancellation_reason", "Payment was not completed")
    const hidden = new Set((abandoned ?? []).map((row) => row.id as string))
    if (hidden.size) bookings = bookings.filter((booking) => !hidden.has(booking.id as string))
  }
  const now = new Date()
  const toComplete = bookings.filter((booking) => shouldMarkBookingCompleted(booking, now))
  const completedIds = toComplete
    .map((booking) => (typeof booking.id === "string" ? booking.id : null))
    .filter((value): value is string => Boolean(value))

  if (completedIds.length) {
    const admin = createAdminClient()
    await admin
      .from("bookings")
      .update({ status: "completed" })
      .eq("guest_id", session.user.id)
      .eq("status", "confirmed")
      .in("id", completedIds)

    bookings = bookings.map((booking) =>
      typeof booking.id === "string" && completedIds.includes(booking.id)
        ? { ...booking, status: "completed" }
        : booking
    )
  }

  const listingIds = Array.from(
    new Set(bookings.map((row) => (typeof row.listing_id === "string" ? row.listing_id : null)).filter(Boolean))
  ) as string[]
  const hostIds = Array.from(
    new Set(bookings.map((row) => (typeof row.host_id === "string" ? row.host_id : null)).filter(Boolean))
  ) as string[]

  // Address, access and on-site contact columns aren't readable by signed-in users (column grants),
  // so read listings with the admin client and only pass those fields through for bookings that are
  // confirmed or completed (see `listingForBooking` below).
  const listingReader = createAdminClient()
  const loadListings = async () => {
    if (!listingIds.length) return [] as Record<string, unknown>[]
    const withAccess = await listingReader.from("listings").select(LISTING_SAFE_FIELDS).in("id", listingIds)
    if (!withAccess.error) return (withAccess.data ?? []) as Record<string, unknown>[]
    if (!isMissingColumnError(withAccess.error.message)) return [] as Record<string, unknown>[]
    const fallback = await listingReader.from("listings").select(LISTING_SAFE_FIELDS_FALLBACK).in("id", listingIds)
    if (!fallback.error) return (fallback.data ?? []) as Record<string, unknown>[]
    return [] as Record<string, unknown>[]
  }

  const [{ data: photosData }, { data: hostsData }, { data: reviewsData }, { data: conversationsData }, listingsData] =
    await Promise.all([
      listingIds.length
        ? supabase
            .from("listing_photos")
            .select("listing_id, url, order_index")
            .in("listing_id", listingIds)
            .order("order_index", { ascending: true })
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      hostIds.length
        ? supabase
            .from(PUBLIC_PROFILES_TABLE)
            .select(PUBLIC_PROFILE_NAME_AVATAR_COLUMNS)
            .in("id", hostIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      listingIds.length
        ? supabase
            .from("listing_reviews")
            .select("id, booking_id, listing_id, rating, rating_overall, comment, created_at")
            .eq("guest_id", session.user.id)
            .in("listing_id", listingIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      bookings.length
        ? supabase
            .from("conversations")
            .select("id, host_id, last_message_at")
            .eq("guest_id", session.user.id)
            .order("last_message_at", { ascending: false, nullsFirst: false })
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      loadListings(),
    ])

  const firstPhotoByListing = new Map<string, string>()
  for (const photo of (photosData ?? []) as Record<string, unknown>[]) {
    const listingId = typeof photo.listing_id === "string" ? photo.listing_id : null
    const url = typeof photo.url === "string" ? photo.url : null
    if (!listingId || !url || firstPhotoByListing.has(listingId)) continue
    firstPhotoByListing.set(listingId, url)
  }

  const listingMap = new Map(
    (listingsData as Record<string, unknown>[]).map((row) => {
      const listingId = typeof row.id === "string" ? row.id : ""
      const fallbackLocation =
        typeof row.location === "string"
          ? row.location
          : [row.city ?? row.location_city, row.state ?? row.location_state]
              .filter((part): part is string => typeof part === "string" && part.length > 0)
              .join(", ")
      const houseRules = resolveHouseRules(
        row.house_rules,
        typeof row.house_rules_custom === "string" ? row.house_rules_custom : null
      )
      return [
        listingId,
        {
          id: listingId,
          title: typeof row.title === "string" ? row.title : null,
          service_type: typeof row.service_type === "string" ? row.service_type : "sauna",
          sauna_type: typeof row.sauna_type === "string" ? row.sauna_type : null,
          location: fallbackLocation || "Location shared after booking",
          location_address: typeof row.location_address === "string" ? row.location_address : null,
          city: typeof row.city === "string" ? row.city : typeof row.location_city === "string" ? row.location_city : null,
          state:
            typeof row.state === "string" ? row.state : typeof row.location_state === "string" ? row.location_state : null,
          country: typeof row.country === "string" ? row.country : null,
          lat: typeof row.lat === "number" ? row.lat : null,
          lng: typeof row.lng === "number" ? row.lng : null,
          photo_url: firstPhotoByListing.get(listingId) ?? null,
          access_type: typeof row.access_type === "string" ? row.access_type : null,
          access_instructions: typeof row.access_instructions === "string" ? row.access_instructions : null,
          access_code_send_timing:
            typeof row.access_code_send_timing === "string" ? row.access_code_send_timing : null,
          onsite_contact_name:
            typeof row.onsite_contact_name === "string" ? row.onsite_contact_name : null,
          onsite_contact_phone:
            typeof row.onsite_contact_phone === "string" ? row.onsite_contact_phone : null,
          house_rules: houseRules.rules,
          house_rules_note: houseRules.custom,
        },
      ]
    })
  )

  const hostMap = new Map(
    ((hostsData ?? []) as Record<string, unknown>[]).map((row) => [
      typeof row.id === "string" ? row.id : "",
      {
        id: typeof row.id === "string" ? row.id : "",
        full_name: typeof row.full_name === "string" ? row.full_name : null,
        avatar_url: typeof row.avatar_url === "string" ? row.avatar_url : null,
      },
    ])
  )
  // One thread per guest and host, so a booking's thread is the one with its host.
  const conversationByHost = new Map<string, string>()
  for (const row of (conversationsData ?? []) as Record<string, unknown>[]) {
    const hostKey = typeof row.host_id === "string" ? row.host_id : null
    if (hostKey && typeof row.id === "string" && !conversationByHost.has(hostKey)) {
      conversationByHost.set(hostKey, row.id)
    }
  }

  const reviewMap = new Map<string, { id: string; rating: number; comment: string | null; created_at: string | null }>()
  for (const row of (reviewsData ?? []) as Record<string, unknown>[]) {
    const bookingId = typeof row.booking_id === "string" ? row.booking_id : null
    if (!bookingId || reviewMap.has(bookingId)) continue
    reviewMap.set(bookingId, {
      id: typeof row.id === "string" ? row.id : "",
      rating: Number(row.rating_overall ?? row.rating ?? 0),
      comment: typeof row.comment === "string" ? row.comment : null,
      created_at: typeof row.created_at === "string" ? row.created_at : null,
    })
  }

  type ListingSummary = NonNullable<ReturnType<typeof listingMap.get>>
  const listingForBooking = (listing: ListingSummary | null, status: unknown): ListingSummary | null => {
    if (!listing) return null
    if (status === "confirmed" || status === "completed") return listing
    const area = [listing.city, listing.state].filter(Boolean).join(", ")
    return {
      ...listing,
      location: area || "Location shared after booking",
      location_address: null,
      lat: null,
      lng: null,
      access_instructions: null,
      onsite_contact_name: null,
      onsite_contact_phone: null,
    }
  }

  const pendingReschedules = await loadPendingRescheduleRequests(
    listingReader,
    bookings.map((row) => row.id).filter((value): value is string => typeof value === "string")
  )

  const payload = bookings.map((booking) => {
    const listingId = typeof booking.listing_id === "string" ? booking.listing_id : null
    const hostId = typeof booking.host_id === "string" ? booking.host_id : null
    return {
      id: typeof booking.id === "string" ? booking.id : "",
      listing_id: listingId,
      host_id: hostId,
      guest_id: typeof booking.guest_id === "string" ? booking.guest_id : null,
      session_date: typeof booking.session_date === "string" ? booking.session_date : null,
      start_time: typeof booking.start_time === "string" ? booking.start_time : null,
      end_time: typeof booking.end_time === "string" ? booking.end_time : null,
      duration_hours:
        typeof booking.duration_hours === "number" ? booking.duration_hours : Number(booking.duration_hours ?? 0),
      guest_count: typeof booking.guest_count === "number" ? booking.guest_count : Number(booking.guest_count ?? 0),
      status: typeof booking.status === "string" ? booking.status : "pending",
      subtotal: typeof booking.subtotal === "number" ? booking.subtotal : Number(booking.subtotal ?? 0),
      service_fee: typeof booking.service_fee === "number" ? booking.service_fee : Number(booking.service_fee ?? 0),
      total_charged:
        typeof booking.total_charged === "number" ? booking.total_charged : Number(booking.total_charged ?? 0),
      price_per_person:
        typeof booking.price_per_person === "number"
          ? booking.price_per_person
          : Number(booking.price_per_person ?? 0),
      access_code: typeof booking.access_code === "string" ? booking.access_code : null,
      access_code_sent_at: typeof booking.access_code_sent_at === "string" ? booking.access_code_sent_at : null,
      waiver_version: typeof booking.waiver_version === "string" ? booking.waiver_version : null,
      waiver_accepted_at: typeof booking.waiver_accepted_at === "string" ? booking.waiver_accepted_at : null,
      refund_amount:
        typeof booking.refund_amount === "number" ? booking.refund_amount : Number(booking.refund_amount ?? 0),
      refund_status: typeof booking.refund_status === "string" ? booking.refund_status : null,
      refunded_amount:
        typeof booking.refunded_amount === "number" ? booking.refunded_amount : Number(booking.refunded_amount ?? 0),
      refunded_at: typeof booking.refunded_at === "string" ? booking.refunded_at : null,
      review_submitted: Boolean(booking.review_submitted),
      confirmation_deadline:
        typeof booking.confirmation_deadline === "string" ? booking.confirmation_deadline : null,
      host_decline_reason:
        typeof booking.host_decline_reason === "string" ? booking.host_decline_reason : null,
      host_actioned_at:
        typeof booking.host_actioned_at === "string" ? booking.host_actioned_at : null,
      created_at: typeof booking.created_at === "string" ? booking.created_at : null,
      updated_at: typeof booking.updated_at === "string" ? booking.updated_at : null,
      conversation_id: hostId ? conversationByHost.get(hostId) ?? null : null,
      listings: listingForBooking(listingId ? listingMap.get(listingId) ?? null : null, booking.status),
      host: hostId ? hostMap.get(hostId) ?? null : null,
      review: typeof booking.id === "string" ? reviewMap.get(booking.id) ?? null : null,
      pending_reschedule: typeof booking.id === "string" ? pendingReschedules.get(booking.id) ?? null : null,
    }
  })

  return NextResponse.json({ bookings: payload })
}

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, {
    maxRequests: 20,
    windowMs: 60 * 1000,
    identifier: "bookings",
  })
  if (limited) return limited

  const { error: authError } = await requireAuth()
  if (authError) return authError

  await req.text()
  return NextResponse.json(
    { error: "Direct booking creation is disabled. Use /api/stripe/checkout." },
    { status: 405 }
  )
}
