import { NextRequest, NextResponse } from "next/server"

import { sendAutomatedBookingHostConfirmationReminderMessage } from "@/lib/automated-messages"
import {
  sendGuestStartingSoonEmail,
  sendHostBookingRequestReminderEmail,
  sendHostTwoHourReminder,
} from "@/lib/emails"
import { reportError } from "@/lib/monitoring/report-error"
import { marketDateString, sessionInstant } from "@/lib/session-time"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Time-sensitive notifications, called every 10 minutes by Supabase Cron (pg_cron + pg_net),
 * because Vercel Hobby crons run at most once a day. Each send is tagged on the booking's
 * automated_messages_sent, so a booking never gets the same notice twice.
 *
 * - Host, ~2 hours before: "start heating the sauna" (+ meet the guest if on site).
 * - Guest, ~2 hours before: address, entry reminder, what to bring.
 * - Host, unanswered booking request: 12 hours and 2 hours before it expires.
 */

export const dynamic = "force-dynamic"
export const maxDuration = 60

const STARTING_SOON_MAX_MIN = 120
/** Too close to the start to be useful (the guest is likely on the way). */
const STARTING_SOON_MIN_MIN = 15
/** A guest who booked within this window just got the confirmation; skip their reminder. */
const RECENTLY_BOOKED_MIN = 60

const TAG_HOST_SOON = "host_starting_soon"
const TAG_GUEST_SOON = "guest_starting_soon"
const TAG_REQUEST_12H = "request_to_book_reminder_12h"
const TAG_REQUEST_2H = "request_to_book_reminder_2h"

type ConfirmedRow = {
  id: string
  guest_id: string
  host_id: string
  listing_id: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  created_at: string | null
  access_code_sent: boolean | null
  automated_messages_sent: string[] | null
}

type PendingRow = {
  id: string
  guest_id: string
  host_id: string
  listing_id: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  guest_count: number | null
  total_charged: number | null
  host_payout: number | null
  confirmation_deadline: string | null
  automated_messages_sent: string[] | null
}

type ListingRow = {
  id: string
  title: string | null
  service_type: string | null
  access_type: string | null
  location_address: string | null
  city: string | null
  state: string | null
  onsite_contact_name: string | null
  onsite_contact_phone: string | null
}

function authorized(request: NextRequest) {
  const supplied =
    request.headers.get("x-cron-secret") ??
    request.headers.get("cron_secret") ??
    request.headers.get("authorization")?.replace("Bearer ", "")
  return Boolean(process.env.CRON_SECRET) && supplied === process.env.CRON_SECRET
}

function deadlineLabel(value: string | null) {
  if (!value) return "soon"
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return "soon"
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(parsed)
}

async function run() {
  const admin = createAdminClient()
  const now = new Date()
  const today = marketDateString(now)
  const tomorrow = marketDateString(new Date(now.getTime() + 24 * 60 * 60 * 1000))

  const [confirmedRes, pendingRes] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "id, guest_id, host_id, listing_id, session_date, start_time, end_time, created_at, access_code_sent, automated_messages_sent"
      )
      .eq("status", "confirmed")
      .in("session_date", [today, tomorrow]),
    admin
      .from("bookings")
      .select(
        "id, guest_id, host_id, listing_id, session_date, start_time, end_time, guest_count, total_charged, host_payout, confirmation_deadline, automated_messages_sent"
      )
      .eq("status", "pending_host")
      .not("confirmation_deadline", "is", null),
  ])
  if (confirmedRes.error) throw new Error(`confirmed bookings query failed: ${confirmedRes.error.message}`)
  if (pendingRes.error) throw new Error(`pending requests query failed: ${pendingRes.error.message}`)

  // Confirmed sessions starting in the next 2 hours that still need a notice.
  const soon = ((confirmedRes.data ?? []) as ConfirmedRow[]).filter((b) => {
    const startsAt = sessionInstant(b.session_date, b.start_time)
    if (!startsAt) return false
    const minutes = (startsAt.getTime() - now.getTime()) / 60000
    if (minutes <= STARTING_SOON_MIN_MIN || minutes > STARTING_SOON_MAX_MIN) return false
    const tags = new Set(b.automated_messages_sent ?? [])
    return !tags.has(TAG_HOST_SOON) || !tags.has(TAG_GUEST_SOON)
  })

  // Requests whose deadline is within 12 hours (or 2 hours) and that haven't had that nudge.
  const nudges = ((pendingRes.data ?? []) as PendingRow[])
    .map((b) => {
      const deadline = b.confirmation_deadline ? new Date(b.confirmation_deadline) : null
      if (!deadline || Number.isNaN(deadline.getTime())) return null
      const msLeft = deadline.getTime() - now.getTime()
      if (msLeft <= 0) return null
      const tags = new Set(b.automated_messages_sent ?? [])
      if (msLeft <= 2 * 60 * 60 * 1000 && !tags.has(TAG_REQUEST_2H)) return { booking: b, tag: TAG_REQUEST_2H, urgency: "2h" as const }
      if (msLeft <= 12 * 60 * 60 * 1000 && msLeft > 2 * 60 * 60 * 1000 && !tags.has(TAG_REQUEST_12H)) {
        return { booking: b, tag: TAG_REQUEST_12H, urgency: "12h" as const }
      }
      return null
    })
    .filter((n): n is NonNullable<typeof n> => n !== null)

  const result = { host_starting_soon: 0, guest_starting_soon: 0, request_reminders: 0, errors: 0 }
  if (!soon.length && !nudges.length) return result

  const listingIds = [...new Set([...soon, ...nudges.map((n) => n.booking)].map((b) => b.listing_id).filter(Boolean))] as string[]
  const userIds = [...new Set([...soon, ...nudges.map((n) => n.booking)].flatMap((b) => [b.guest_id, b.host_id]))]

  const [{ data: listingsRaw }, { data: profilesRaw }] = await Promise.all([
    listingIds.length
      ? admin
          .from("listings")
          .select("id, title, service_type, access_type, location_address, city, state, onsite_contact_name, onsite_contact_phone")
          .in("id", listingIds)
      : Promise.resolve({ data: [] as ListingRow[] }),
    userIds.length
      ? admin.from("profiles").select("id, full_name").in("id", userIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null }> }),
  ])
  const listings = new Map((listingsRaw ?? []).map((l) => [l.id as string, l as ListingRow]))
  const names = new Map((profilesRaw ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? null]))
  const emails = new Map<string, string>()
  for (const id of userIds) {
    const { data } = await admin.auth.admin.getUserById(id)
    if (data.user?.email) emails.set(id, data.user.email)
  }

  for (const booking of soon) {
    const listing = booking.listing_id ? listings.get(booking.listing_id) : null
    if (!listing) continue
    const tags = new Set(booking.automated_messages_sent ?? [])
    const title = listing.title ?? "your sauna"
    let changed = false

    try {
      if (!tags.has(TAG_HOST_SOON)) {
        const sent = await sendHostTwoHourReminder({
          hostId: booking.host_id,
          hostEmail: emails.get(booking.host_id) ?? null,
          guestName: names.get(booking.guest_id) ?? null,
          listingTitle: title,
          sessionDate: booking.session_date,
          startTime: booking.start_time,
          endTime: booking.end_time,
          accessType: listing.access_type,
          bookingId: booking.id,
        })
        if (sent.sent) {
          tags.add(TAG_HOST_SOON)
          changed = true
          result.host_starting_soon++
        }
      }

      if (!tags.has(TAG_GUEST_SOON)) {
        const createdAt = booking.created_at ? new Date(booking.created_at).getTime() : 0
        const justBooked = createdAt > 0 && now.getTime() - createdAt < RECENTLY_BOOKED_MIN * 60000
        if (justBooked) {
          // They just got the confirmation (and entry details); count it as covered.
          tags.add(TAG_GUEST_SOON)
          changed = true
        } else {
          const address = [listing.location_address, listing.city, listing.state]
            .filter((part): part is string => typeof part === "string" && part.length > 0)
            .join(", ")
          const sent = await sendGuestStartingSoonEmail({
            guestId: booking.guest_id,
            guestEmail: emails.get(booking.guest_id) ?? null,
            guestName: names.get(booking.guest_id) ?? null,
            listingTitle: title,
            sessionDate: booking.session_date,
            startTime: booking.start_time,
            endTime: booking.end_time,
            address: address || null,
            accessType: listing.access_type,
            accessDetailsSent: Boolean(booking.access_code_sent),
            onsiteContactName: listing.onsite_contact_name,
            onsiteContactPhone: listing.onsite_contact_phone,
            bookingId: booking.id,
          })
          if (sent.sent) {
            tags.add(TAG_GUEST_SOON)
            changed = true
            result.guest_starting_soon++
          }
        }
      }
    } catch (error) {
      result.errors++
      reportError(error, "reminders", { bookingId: booking.id, step: "starting_soon" })
    }

    if (changed) {
      await admin.from("bookings").update({ automated_messages_sent: Array.from(tags) }).eq("id", booking.id)
    }
  }

  for (const { booking, tag, urgency } of nudges) {
    const listing = booking.listing_id ? listings.get(booking.listing_id) : null
    const hostEmail = emails.get(booking.host_id) ?? null
    if (!listing || !hostEmail) continue
    const hostName = names.get(booking.host_id) ?? null
    try {
      const [emailResult] = await Promise.allSettled([
        sendHostBookingRequestReminderEmail({
          urgency,
          booking_id: booking.id,
          listing_title: listing.title ?? "Your listing",
          listing_id: booking.listing_id,
          service_type: listing.service_type ?? "sauna",
          session_date: booking.session_date,
          start_time: booking.start_time,
          end_time: booking.end_time,
          guest_count: Number(booking.guest_count ?? 1),
          total_charged: Number(booking.total_charged ?? 0),
          host_payout: Number(booking.host_payout ?? 0),
          guest_id: booking.guest_id,
          guest_name: names.get(booking.guest_id) ?? null,
          guest_email: null,
          host_id: booking.host_id,
          host_name: hostName,
          host_email: hostEmail,
          confirmation_deadline: booking.confirmation_deadline,
        }),
        sendAutomatedBookingHostConfirmationReminderMessage({
          bookingId: booking.id,
          listingId: listing.id,
          listingTitle: listing.title ?? "your listing",
          guestId: booking.guest_id,
          hostId: booking.host_id,
          hostName: hostName?.split(" ")[0] ?? "Host",
          deadlineLabel: deadlineLabel(booking.confirmation_deadline),
          urgency,
        }),
      ])
      if (emailResult.status === "fulfilled" && emailResult.value?.sent) {
        const tags = new Set(booking.automated_messages_sent ?? [])
        tags.add(tag)
        // A 2-hour nudge also covers the 12-hour one, so the daily job doesn't send it late.
        if (tag === TAG_REQUEST_2H) tags.add(TAG_REQUEST_12H)
        await admin.from("bookings").update({ automated_messages_sent: Array.from(tags) }).eq("id", booking.id)
        result.request_reminders++
      }
    } catch (error) {
      result.errors++
      reportError(error, "reminders", { bookingId: booking.id, step: `request_${urgency}` })
    }
  }

  return result
}

async function handle(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const processed = await run()
    return NextResponse.json({ ok: true, processed })
  } catch (error) {
    reportError(error, "reminders", { step: "notifications_tick" })
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}

export const GET = handle
export const POST = handle
