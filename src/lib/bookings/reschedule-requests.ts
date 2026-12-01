import type { SupabaseClient } from "@supabase/supabase-js"

import { rescheduleBooking } from "@/lib/bookings/reschedule-booking"
import { parseSessionStart } from "@/lib/cancellations"
import {
  sendRescheduleDecisionEmail,
  sendRescheduleRequestEmails,
} from "@/lib/emails/reschedule"

/** How long the host has to answer before the request lapses and the held time is released. */
export const RESCHEDULE_REQUEST_TTL_MS = 24 * 60 * 60 * 1000

export type RescheduleRequestRow = {
  id: string
  booking_id: string
  requested_by: string
  session_date: string
  start_time: string
  end_time: string
  reason: string | null
  status: "pending" | "approved" | "declined" | "expired" | "withdrawn"
  expires_at: string
  decided_at: string | null
  created_at: string
}

export type RescheduleRequestSummary = Pick<
  RescheduleRequestRow,
  "id" | "session_date" | "start_time" | "end_time" | "reason" | "expires_at" | "created_at"
>

type Result<T = Record<string, unknown>> = { ok: true; value: T } | { ok: false; status: number; error: string }

function toSummary(row: RescheduleRequestRow): RescheduleRequestSummary {
  return {
    id: row.id,
    session_date: row.session_date,
    start_time: row.start_time,
    end_time: row.end_time,
    reason: row.reason,
    expires_at: row.expires_at,
    created_at: row.created_at,
  }
}

/** Pending requests keyed by booking id, for the host and guest booking lists. */
export async function loadPendingRescheduleRequests(
  admin: SupabaseClient,
  bookingIds: string[]
): Promise<Map<string, RescheduleRequestSummary>> {
  const map = new Map<string, RescheduleRequestSummary>()
  if (!bookingIds.length) return map
  const { data, error } = await admin
    .from("booking_reschedule_requests")
    .select("*")
    .in("booking_id", bookingIds)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
  if (error) {
    console.error("[reschedule-requests] load failed", error.message)
    return map
  }
  for (const row of (data ?? []) as RescheduleRequestRow[]) map.set(row.booking_id, toSummary(row))
  return map
}

async function releaseHeldSlot(admin: SupabaseClient, requestId: string) {
  await admin.from("booked_slots").delete().eq("reschedule_request_id", requestId)
}

async function contactsFor(admin: SupabaseClient, booking: Record<string, unknown>) {
  const [{ data: listing }, { data: guest }, { data: host }, guestAuth, hostAuth] = await Promise.all([
    admin.from("listings").select("id, title").eq("id", booking.listing_id as string).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", booking.guest_id as string).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", booking.host_id as string).maybeSingle(),
    admin.auth.admin.getUserById(booking.guest_id as string),
    admin.auth.admin.getUserById(booking.host_id as string),
  ])
  const first = (name: unknown, fallback: string) =>
    (typeof name === "string" ? name.trim().split(/\s+/)[0] : "") || fallback
  return {
    listingTitle: (listing?.title as string | null) ?? "your sauna",
    guestFirstName: first(guest?.full_name, "Your guest"),
    hostFirstName: first(host?.full_name, "Your host"),
    guestEmail: guestAuth.data.user?.email ?? null,
    hostEmail: hostAuth.data.user?.email ?? null,
  }
}

/**
 * Records a guest's proposed new time and holds it. Any earlier pending request for the booking is
 * withdrawn first (one open request per booking). Called by rescheduleBooking after it has checked
 * the time against availability, blackout dates and other bookings.
 */
export async function createRescheduleRequest(params: {
  admin: SupabaseClient
  booking: Record<string, unknown>
  guestUserId: string
  sessionDate: string
  startTime: string
  endTime: string
  reason?: string
}): Promise<Result<RescheduleRequestSummary>> {
  const { admin, booking, guestUserId, sessionDate, startTime, endTime } = params
  const bookingId = booking.id as string

  const { data: open } = await admin
    .from("booking_reschedule_requests")
    .select("id")
    .eq("booking_id", bookingId)
    .eq("status", "pending")
  for (const row of open ?? []) {
    await releaseHeldSlot(admin, row.id as string)
    await admin
      .from("booking_reschedule_requests")
      .update({ status: "withdrawn", decided_at: new Date().toISOString() })
      .eq("id", row.id)
  }

  // Don't let the request outlive the original session: the host must answer before it starts.
  const originalStart = parseSessionStart(booking.session_date as string, booking.start_time as string)
  const ttlExpiry = Date.now() + RESCHEDULE_REQUEST_TTL_MS
  const expiresAt = new Date(
    originalStart ? Math.min(ttlExpiry, originalStart.getTime()) : ttlExpiry
  ).toISOString()

  const { data: request, error: insertError } = await admin
    .from("booking_reschedule_requests")
    .insert({
      booking_id: bookingId,
      requested_by: guestUserId,
      session_date: sessionDate,
      start_time: startTime,
      end_time: endTime,
      reason: params.reason?.trim() || null,
      expires_at: expiresAt,
    })
    .select("*")
    .single()
  if (insertError || !request) {
    return { ok: false, status: 500, error: insertError?.message ?? "Unable to request a new time" }
  }

  const { error: holdError } = await admin.from("booked_slots").insert({
    listing_id: booking.listing_id,
    guest_id: booking.guest_id,
    booking_id: bookingId,
    reschedule_request_id: request.id,
    session_date: sessionDate,
    start_time: startTime,
    end_time: endTime,
    status: "confirmed",
  })
  const overlapsOnlyItself = async () => {
    // Moving by less than the session length overlaps the booking's own current slot, which the
    // exclusion constraint also counts. That's fine: the overlapping part is already the guest's.
    const { data: others } = await admin
      .from("booked_slots")
      .select("id")
      .eq("listing_id", booking.listing_id as string)
      .eq("session_date", sessionDate)
      .in("status", ["pending_payment", "confirmed"])
      .or(`booking_id.is.null,booking_id.neq.${bookingId}`)
      .lt("start_time", endTime)
      .gt("end_time", startTime)
      .limit(1)
    return !others?.length
  }
  const taken = Boolean(holdError) && (holdError?.code === "23P01" || /overlap|exclu/i.test(holdError?.message ?? ""))
  if (holdError && !(taken && (await overlapsOnlyItself()))) {
    await admin.from("booking_reschedule_requests").delete().eq("id", request.id)
    return {
      ok: false,
      status: taken ? 409 : 500,
      error: taken ? "This time slot is no longer available" : holdError.message,
    }
  }

  try {
    const contacts = await contactsFor(admin, booking)
    await sendRescheduleRequestEmails({
      bookingId,
      listingTitle: contacts.listingTitle,
      guestEmail: contacts.guestEmail,
      guestId: booking.guest_id as string,
      hostEmail: contacts.hostEmail,
      hostId: booking.host_id as string,
      guestFirstName: contacts.guestFirstName,
      current: {
        sessionDate: booking.session_date as string,
        startTime: booking.start_time as string,
        endTime: booking.end_time as string,
      },
      proposed: { sessionDate, startTime, endTime },
      reason: params.reason?.trim() || null,
      expiresAt,
    })
  } catch (emailError) {
    console.error("[reschedule-requests] request emails failed", emailError)
  }

  return { ok: true, value: toSummary(request as RescheduleRequestRow) }
}

async function loadPendingForBooking(admin: SupabaseClient, bookingId: string) {
  const [{ data: booking }, { data: request }] = await Promise.all([
    admin.from("bookings").select("*").eq("id", bookingId).maybeSingle(),
    admin
      .from("booking_reschedule_requests")
      .select("*")
      .eq("booking_id", bookingId)
      .eq("status", "pending")
      .maybeSingle(),
  ])
  return {
    booking: booking as Record<string, unknown> | null,
    request: request as RescheduleRequestRow | null,
  }
}

export async function approveRescheduleRequest(params: {
  admin: SupabaseClient
  bookingId: string
  hostUserId: string
}): Promise<Result<Record<string, unknown>>> {
  const { admin, bookingId, hostUserId } = params
  const { booking, request } = await loadPendingForBooking(admin, bookingId)
  if (!booking) return { ok: false, status: 404, error: "Booking not found" }
  if (booking.host_id !== hostUserId) return { ok: false, status: 403, error: "Forbidden" }
  if (!request) return { ok: false, status: 409, error: "There's no pending reschedule request for this booking" }

  if (new Date(request.expires_at).getTime() <= Date.now()) {
    await expireRequest(admin, request, booking)
    return { ok: false, status: 409, error: "This request expired. The original time still stands." }
  }

  // Free the held time so the move itself doesn't collide with it, then apply through the normal
  // reschedule path (availability, slot and email handling all stay in one place).
  await releaseHeldSlot(admin, request.id)
  const applied = await rescheduleBooking({
    admin,
    bookingId,
    actorUserId: booking.guest_id as string,
    requestedBy: "guest",
    sessionDate: request.session_date,
    startTime: request.start_time.slice(0, 5),
    endTime: request.end_time.slice(0, 5),
    reason: request.reason ?? undefined,
    approvedByHost: true,
  })

  if (!applied.ok || !applied.booking) {
    await admin
      .from("booking_reschedule_requests")
      .update({ status: "expired", decided_at: new Date().toISOString() })
      .eq("id", request.id)
    return applied.ok
      ? { ok: false, status: 409, error: "The new time couldn't be applied. The original time still stands." }
      : { ok: false, status: applied.status, error: applied.error }
  }

  await admin
    .from("booking_reschedule_requests")
    .update({ status: "approved", decided_at: new Date().toISOString() })
    .eq("id", request.id)
  return { ok: true, value: applied.booking }
}

export async function declineRescheduleRequest(params: {
  admin: SupabaseClient
  bookingId: string
  hostUserId: string
}): Promise<Result<null>> {
  const { admin, bookingId, hostUserId } = params
  const { booking, request } = await loadPendingForBooking(admin, bookingId)
  if (!booking) return { ok: false, status: 404, error: "Booking not found" }
  if (booking.host_id !== hostUserId) return { ok: false, status: 403, error: "Forbidden" }
  if (!request) return { ok: false, status: 409, error: "There's no pending reschedule request for this booking" }

  await releaseHeldSlot(admin, request.id)
  await admin
    .from("booking_reschedule_requests")
    .update({ status: "declined", decided_at: new Date().toISOString() })
    .eq("id", request.id)

  await notifyGuestOfDecision(admin, booking, request, "declined")
  return { ok: true, value: null }
}

/** The guest takes their request back; the original time stands. */
export async function withdrawRescheduleRequest(params: {
  admin: SupabaseClient
  bookingId: string
  guestUserId: string
}): Promise<Result<null>> {
  const { admin, bookingId, guestUserId } = params
  const { booking, request } = await loadPendingForBooking(admin, bookingId)
  if (!booking) return { ok: false, status: 404, error: "Booking not found" }
  if (booking.guest_id !== guestUserId) return { ok: false, status: 403, error: "Forbidden" }
  if (!request) return { ok: true, value: null }

  await releaseHeldSlot(admin, request.id)
  await admin
    .from("booking_reschedule_requests")
    .update({ status: "withdrawn", decided_at: new Date().toISOString() })
    .eq("id", request.id)
  return { ok: true, value: null }
}

async function notifyGuestOfDecision(
  admin: SupabaseClient,
  booking: Record<string, unknown>,
  request: RescheduleRequestRow,
  outcome: "declined" | "expired"
) {
  try {
    const contacts = await contactsFor(admin, booking)
    await sendRescheduleDecisionEmail({
      bookingId: booking.id as string,
      guestId: booking.guest_id as string,
      guestEmail: contacts.guestEmail,
      hostFirstName: contacts.hostFirstName,
      listingTitle: contacts.listingTitle,
      outcome,
      current: {
        sessionDate: booking.session_date as string,
        startTime: booking.start_time as string,
        endTime: booking.end_time as string,
      },
      proposed: { sessionDate: request.session_date, startTime: request.start_time, endTime: request.end_time },
    })
  } catch (emailError) {
    console.error("[reschedule-requests] decision email failed", emailError)
  }
}

async function expireRequest(admin: SupabaseClient, request: RescheduleRequestRow, booking: Record<string, unknown> | null) {
  await releaseHeldSlot(admin, request.id)
  const { data: updated } = await admin
    .from("booking_reschedule_requests")
    .update({ status: "expired", decided_at: new Date().toISOString() })
    .eq("id", request.id)
    .eq("status", "pending")
    .select("id")
  if (updated?.length && booking && (booking.status === "confirmed" || booking.status === "pending_host")) {
    await notifyGuestOfDecision(admin, booking, request, "expired")
  }
}

/** Daily cron: lapse requests the host never answered and release their held times. */
export async function expireRescheduleRequests(admin: SupabaseClient) {
  const { data } = await admin
    .from("booking_reschedule_requests")
    .select("*")
    .eq("status", "pending")
    .lte("expires_at", new Date().toISOString())
    .limit(100)
  let expired = 0
  for (const request of (data ?? []) as RescheduleRequestRow[]) {
    const { data: booking } = await admin.from("bookings").select("*").eq("id", request.booking_id).maybeSingle()
    await expireRequest(admin, request, booking as Record<string, unknown> | null)
    expired += 1
  }
  return { expired }
}
