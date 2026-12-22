import { formatMoney } from "@/lib/cancellations"
import { formatBookingTime, formatTimeSpan } from "@/lib/emails/send"
import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"
import type { SummaryRow } from "@/lib/emails/render-layout"
import { loadBookingConfirmationExtras } from "@/lib/emails/booking-confirmation-extras"

const APP_URL = THRML_APP_URL

/** Hosts see bookings under My listings; ?booking= opens that listing's list at the booking. */
export function hostBookingUrl(bookingId?: string | null) {
  return `${APP_URL}/dashboard/listings${bookingId ? `?booking=${encodeURIComponent(bookingId)}` : ""}`
}

type BookingEmailPayload = {
  id: string
  guest_id?: string | null
  host_id?: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  total_charged: number | null
  host_payout?: number | null
  guest_count?: number | null
  guest_name: string | null
  guest_email: string | null
  host_name: string | null
  host_email: string | null
  listing_title: string | null
  service_type: string | null
  listing_id?: string | null
  listing_access_type?: string | null
  listing_location_label?: string | null
  listing_access_instructions?: string | null
  access_code?: string | null
  cancellation_policy?: string | null
  cancellation_reason?: string | null
}

type HostPenaltyEmailPayload = {
  penaltyAmount: number
  policyApplied: string
}

type BookingConfirmedEmailPayload = {
  booking_id: string
  guest_id?: string | null
  host_id?: string | null
  listing_title: string | null
  service_type?: string | null
  listing_access_type: string | null
  listing_access_code_send_timing?: string | null
  listing_location_label?: string | null
  listing_access_instructions?: string | null
  listing_cancellation_policy?: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  duration_hours: number | null
  guest_count: number | null
  total_charged: number | null
  host_payout: number | null
  access_code: string | null
  guest_name: string | null
  guest_email: string | null
  host_name: string | null
  host_email: string | null
}

type BookingRequestEmailPayload = {
  booking_id: string
  listing_title: string | null
  listing_id?: string | null
  service_type?: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  guest_count: number | null
  total_charged: number | null
  host_payout: number | null
  guest_id?: string | null
  guest_name: string | null
  guest_email: string | null
  host_id?: string | null
  host_name: string | null
  host_email: string | null
  confirmation_deadline: string | null
  host_decline_reason?: string | null
}

function firstName(fullName: string | null | undefined, fallback = "there") {
  const normalized = (fullName ?? "").trim()
  if (!normalized) return fallback
  return normalized.split(" ")[0] ?? fallback
}

function formatLongDate(date: string | null) {
  if (!date) return "Date TBD"
  const parsed = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return "Date TBD"
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed)
}

function formatTimeRange(sessionDate: string | null, startTime: string | null, endTime: string | null) {
  if (!sessionDate || !startTime || !endTime) return "Time TBD"
  // Session times are Seattle wall-clock times; build them in UTC so the server's zone can't shift them.
  const start = new Date(`${sessionDate}T${startTime.slice(0, 5)}:00Z`)
  const end = new Date(`${sessionDate}T${endTime.slice(0, 5)}:00Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "Time TBD"
  return formatTimeSpan(start, end)
}

/** A real instant (e.g. a request deadline), shown in Seattle time. */
function formatDateTime(value: string | null) {
  if (!value) return "within 24 hours"
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return "within 24 hours"
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(parsed)
}

function formatUsd(value: number | null | undefined) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value ?? 0))
}

function serviceEmoji(serviceType: string | null | undefined) {
  const key = (serviceType ?? "").toLowerCase()
  if (key.includes("cold")) return "🧊"
  if (key.includes("float")) return "🌊"
  if (key.includes("massage")) return "💆"
  if (key.includes("yoga")) return "🧘"
  return "🔥"
}

function formatBookingWindow(sessionDate: string | null, startTime: string | null, endTime: string | null) {
  if (!sessionDate || !startTime || !endTime) return "Time TBD"
  return formatBookingTime(`${sessionDate}T${startTime}`, `${sessionDate}T${endTime}`)
}

function normalizeAccessType(value: string | null | undefined) {
  const key = (value ?? "").trim().toLowerCase()
  if (key === "host_present" || key === "keypick") return "host_onsite"
  if (key === "smart_lock") return "code"
  return key
}

/**
 * When the guest gets entry details, in words. Mirrors access-timing.ts: "on_confirm" sends with
 * the booking, "24h_before" in the overnight run the day before, everything else (including
 * "1h_before", lockbox/other and on-site hosts) in the overnight run on the day of the session.
 */
function accessTimingKey(accessType: string | null | undefined, timing: string | null | undefined) {
  const type = normalizeAccessType(accessType)
  if (type === "host_onsite") return "onsite"
  const isCode = type === "code" || type === "lockbox"
  if (isCode && timing === "on_confirm") return "now"
  if (isCode && timing === "24h_before") return "day_before"
  return "day_of"
}

function guestAccessTimingLine(accessType: string | null | undefined, timing: string | null | undefined) {
  switch (accessTimingKey(accessType, timing)) {
    case "onsite":
      return "Your host will meet you when you arrive."
    case "now":
      return "Your entry details are in a separate email, sent with this one."
    case "day_before":
      return "Your entry details arrive by email the day before your session."
    default:
      return "Your entry details arrive by email early on the day of your session."
  }
}

function hostAccessTimingLine(accessType: string | null | undefined, timing: string | null | undefined) {
  switch (accessTimingKey(accessType, timing)) {
    case "onsite":
      return "You're meeting this guest in person. We'll send you both a reminder on the day."
    case "now":
      return "We've sent your guest the entry details. Nothing else to do."
    case "day_before":
      return "We send your guest the entry details the day before. Nothing else to do."
    default:
      return "We send your guest the entry details early on the day of the session. Nothing else to do."
  }
}

/** For the reminder that goes out the day before a session. */
function guestReminderAccessLine(accessType: string | null | undefined, timing: string | null | undefined) {
  switch (accessTimingKey(accessType, timing)) {
    case "now":
      return "Your entry details were in your booking email. You'll find them under Bookings too."
    case "day_before":
      return "Your entry details are in a separate email today."
    default:
      return "Your entry details arrive by email early tomorrow."
  }
}

function policyReminder(cancellationPolicy: string | null | undefined) {
  const key = (cancellationPolicy ?? "").trim().toLowerCase()
  if (key === "strict") return "Free cancellation up to 72 hours before your session."
  if (key === "moderate") return "Free cancellation up to 48 hours before your session."
  return "Free cancellation up to 24 hours before your session."
}

export async function sendGuestCancellationConfirmation(
  booking: BookingEmailPayload,
  refundAmount: number
) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "Your sauna session"
  const refundLine =
    refundAmount > 0
      ? `Your refund of ${formatUsd(refundAmount)} is on its way. It usually shows on your statement within 5 to 10 business days.`
      : "This cancellation came inside the listing's cancellation window, so it isn't eligible for a refund."
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject: `Booking canceled: ${title}`,
    userId: booking.guest_id ?? null,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: `Your booking at ${title} is canceled`,
      kicker: "Booking canceled",
      title: "Your booking is canceled.",
      summary: [
        { label: "Sauna", value: title },
        { label: "Date & time", value: when },
      ],
      paragraphs: [refundLine],
      cta: { label: "Find another sauna", href: `${APP_URL}/explore` },
    },
  })
}

export async function sendHostCancellationNotice(
  booking: BookingEmailPayload,
  _refundAmount: number,
  _penalty?: HostPenaltyEmailPayload,
  _canceledBy: "guest" | "host" = "guest"
) {
  void _canceledBy
  if (!booking.host_email) return { sent: false, error: "Missing host email" }
  const title = booking.listing_title ?? "Your sauna session"
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)

  return sendThrmlLayoutEmail({
    to: booking.host_email,
    subject: `A guest canceled: ${formatLongDate(booking.session_date)}`,
    userId: booking.host_id ?? null,
    push: true,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: `Your ${title} session is open again`,
      kicker: "Booking canceled",
      title: "A guest canceled their booking.",
      summary: [
        { label: "Guest", value: booking.guest_name ?? "Guest" },
        { label: "Sauna", value: title },
        { label: "Date & time", value: when },
      ],
      paragraphs: ["That time is open on your calendar again, so another guest can book it."],
      cta: { label: "View my listings", href: `${APP_URL}/dashboard/listings` },
    },
  })
}

export async function sendGuestHostCancelledNotice(
  booking: BookingEmailPayload,
  refundAmount: number
) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "Your sauna session"
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject: "Your host canceled your booking",
    userId: booking.guest_id ?? null,
    push: true,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: "Your host canceled this booking",
      kicker: "Booking canceled",
      title: "Your host had to cancel.",
      summary: [
        { label: "Sauna", value: title },
        { label: "Date & time", value: when },
      ],
      paragraphs: [
        `We're sorry. You'll get a full refund of ${formatUsd(refundAmount)}, including the service fee. It usually shows on your statement within 5 to 10 business days.`,
      ],
      cta: { label: "Find another sauna", href: `${APP_URL}/explore` },
      footnote: "Questions about this cancellation? Reply to this email.",
    },
  })
}

export async function sendHostCancellationConfirmation(booking: BookingEmailPayload) {
  if (!booking.host_email) return { sent: false, error: "Missing host email" }
  const title = booking.listing_title ?? "Your sauna session"
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)

  return sendThrmlLayoutEmail({
    to: booking.host_email,
    subject: `Cancellation confirmed: ${booking.guest_name ?? "your guest"}`,
    userId: booking.host_id ?? null,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: "Your cancellation is confirmed",
      kicker: "Cancellation confirmed",
      title: "Your cancellation is done.",
      summary: [
        { label: "Guest", value: booking.guest_name ?? "Guest" },
        { label: "Sauna", value: title },
        { label: "Date & time", value: when },
      ],
      paragraphs: ["We've let your guest know, and they get a full refund."],
      cta: { label: "View my listings", href: `${APP_URL}/dashboard/listings` },
    },
  })
}

export async function sendHostNewBookingAlert(booking: BookingConfirmedEmailPayload) {
  if (!booking.host_email) return { sent: false, error: "Missing host email" }
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)

  return sendThrmlLayoutEmail({
    to: booking.host_email,
    subject: `New booking: ${booking.guest_name ?? "a guest"} on ${formatLongDate(booking.session_date)}`,
    userId: booking.host_id ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: `${booking.guest_name ?? "A guest"} booked your sauna`,
      kicker: "New booking",
      title: "You have a new booking.",
      summary: [
        { label: "Guest", value: booking.guest_name ?? "Guest" },
        { label: "Date & time", value: when },
        { label: "Your payout", value: formatUsd(booking.host_payout ?? 0) },
      ],
      paragraphs: [
        hostAccessTimingLine(booking.listing_access_type, booking.listing_access_code_send_timing),
      ],
      cta: { label: "View booking", href: hostBookingUrl(booking.booking_id) },
    },
  })
}

export async function sendHostBookingConfirmedEmail(booking: BookingConfirmedEmailPayload) {
  return sendHostNewBookingAlert(booking)
}

export async function sendGuestBookingConfirmation(booking: BookingConfirmedEmailPayload) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "Your session"
  const accessType = normalizeAccessType(booking.listing_access_type)
  const accessPreview =
    accessType === "host_onsite"
      ? "Your host will meet you when you arrive."
      : guestAccessTimingLine(booking.listing_access_type, booking.listing_access_code_send_timing)
  const locationLabel =
    booking.listing_location_label?.trim() || "Address available in your booking details"
  const when = formatBookingWindow(booking.session_date, booking.start_time, booking.end_time)
  const extras = await loadBookingConfirmationExtras(booking.booking_id)
  const hostFirstName = (booking.host_name ?? "").trim().split(/\s+/)[0] || "Your host"
  const inboxUrl = extras.conversationId
    ? `${APP_URL}/dashboard/messages/${extras.conversationId}`
    : `${APP_URL}/dashboard/messages`

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject: `You're booked: ${title}`,
    userId: booking.guest_id ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: extras.hostNote
        ? `Your session at ${title} is confirmed, and ${hostFirstName} sent you a message`
        : `Your session at ${title} is confirmed`,
      ...(extras.photoUrl ? { photo: { src: extras.photoUrl, alt: title } } : { art: "experience" as const }),
      kicker: "Booking confirmed",
      title: "Your booking is confirmed.",
      summary: [
        { label: "Sauna", value: `${serviceEmoji(booking.service_type)} ${title}` },
        { label: "Address", value: locationLabel },
        { label: "Date & time", value: when },
        { label: "Host", value: booking.host_name ?? "Host" },
        { label: "Total paid", value: formatUsd(booking.total_charged ?? 0) },
      ],
      paragraphs: [accessPreview, policyReminder(booking.listing_cancellation_policy)],
      ...(extras.hostNote
        ? {
            note: {
              label: `Message from ${hostFirstName}`,
              body: extras.hostNote,
              link: { label: "Reply in your thrml inbox", href: inboxUrl },
            },
          }
        : {}),
      cta: { label: "View booking", href: `${APP_URL}/dashboard/bookings` },
      footnote: extras.hostNote
        ? `Messages with ${hostFirstName} live in your thrml inbox, and we'll email you when a new one arrives. To cancel, use your bookings page.`
        : "Questions for your host go through your thrml inbox. To cancel, use your bookings page.",
    },
  })
}

export async function sendGuestBookingConfirmedEmail(booking: BookingConfirmedEmailPayload) {
  return sendGuestBookingConfirmation(booking)
}

export async function sendHostNewReviewEmail(args: {
  hostId: string | null
  hostEmail: string | null
  hostFirstName: string | null
  guestFirstName: string | null
  listingTitle: string
  listingId: string
  ratingOverall: number
  comment: string | null
  ratingCleanliness: number | null
  ratingAccuracy: number | null
  ratingCommunication: number | null
  ratingValue: number | null
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }
  const stars = "★".repeat(Math.max(1, Math.min(5, Math.round(args.ratingOverall))))
  const summary: SummaryRow[] = [
    { label: "Sauna", value: args.listingTitle },
    { label: "Rating", value: `${stars} (${Math.round(args.ratingOverall)}/5)` },
  ]
  if (args.comment) summary.push({ label: "Review", value: args.comment })

  return sendThrmlLayoutEmail({
    to: args.hostEmail,
    subject: `New review for ${args.listingTitle}`,
    userId: args.hostId ?? null,
    push: true,
    preferenceKey: "new_review",
    layout: {
      preview: `New review for ${args.listingTitle}`,
      kicker: "New review",
      title: `${args.guestFirstName ?? "A guest"} left you a review.`,
      summary,
      cta: { label: "View review", href: `${APP_URL}/dashboard/listings/${args.listingId}#reviews` },
    },
  })
}

export async function sendHostNewReviewNotification(args: {
  hostId: string | null
  hostEmail: string | null
  guestFirstName: string | null
  listingTitle: string
  listingId: string
  ratingOverall: number
  comment: string | null
}) {
  return sendHostNewReviewEmail({
    hostId: args.hostId,
    hostEmail: args.hostEmail,
    hostFirstName: null,
    guestFirstName: args.guestFirstName,
    listingTitle: args.listingTitle,
    listingId: args.listingId,
    ratingOverall: args.ratingOverall,
    comment: args.comment,
    ratingCleanliness: null,
    ratingAccuracy: null,
    ratingCommunication: null,
    ratingValue: null,
  })
}

export async function sendHostPayoutSentEmail(args: {
  bookingId?: string | null
  hostId: string | null
  hostEmail: string | null
  hostFirstName: string | null
  listingTitle: string
  sessionDate: string | null
  guestFullName: string | null
  hostPayout: number
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }

  return sendThrmlLayoutEmail({
    to: args.hostEmail,
    subject: `Session complete: your payout for ${args.listingTitle}`,
    userId: args.hostId ?? null,
    push: true,
    preferenceKey: "payout_sent",
    layout: {
      preview: "Your payout is released about a day after the session",
      kicker: "Session complete",
      title: `Your session with ${args.guestFullName ?? "a guest"} is complete.`,
      summary: [
        { label: "Sauna", value: args.listingTitle },
        { label: "Session date", value: formatLongDate(args.sessionDate) },
        { label: "Payout", value: formatUsd(args.hostPayout) },
      ],
      paragraphs: [
        `Your payout of ${formatUsd(args.hostPayout)} is released to Stripe about 24 hours after the session ends, as long as no issue has been reported. Stripe then sends it to your bank, usually within 2 business days.`,
        "If a guest reports a problem, we hold the payout while we look into it and let you know. You can check its status any time under Earnings.",
        ...(args.bookingId
          ? [
              `Something go wrong, like extra guests, a late finish or damage? Report it within 7 days: ${APP_URL}/report/${args.bookingId}`,
            ]
          : []),
      ],
      cta: { label: "View earnings", href: `${APP_URL}/dashboard/earnings` },
    },
  })
}

export async function sendHostPayoutNotice(args: {
  bookingId?: string | null
  hostId: string | null
  hostEmail: string | null
  hostFirstName: string | null
  listingTitle: string
  sessionDate: string | null
  guestFullName: string | null
  hostPayout: number
}) {
  return sendHostPayoutSentEmail(args)
}

export async function sendPreArrivalReminderEmail(args: {
  guestId: string | null
  guestEmail: string | null
  guestFirstName: string | null
  hostFirstName: string | null
  listingTitle: string
  sessionDate: string | null
  startTime: string | null
  endTime: string | null
  accessType: string | null
  accessTiming?: string | null
  accessCode: string | null
  entryInstructions: string | null
  bookingId: string
}) {
  if (!args.guestEmail) return { sent: false, error: "Missing guest email" }
  const accessType = normalizeAccessType(args.accessType)
  const accessLine =
    accessType === "host_onsite"
      ? "Your host will meet you when you arrive."
      : guestReminderAccessLine(args.accessType, args.accessTiming ?? null)
  const when = formatBookingWindow(args.sessionDate, args.startTime, args.endTime)

  return sendThrmlLayoutEmail({
    to: args.guestEmail,
    subject: `Tomorrow: your session at ${args.listingTitle}`,
    userId: args.guestId ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: "Here's what to know before you go",
      kicker: "Reminder",
      title: "Your session is tomorrow.",
      summary: [
        { label: "Sauna", value: args.listingTitle },
        { label: "Date & time", value: when },
      ],
      paragraphs: [accessLine],
      cta: { label: "View booking", href: `${APP_URL}/dashboard/bookings` },
    },
  })
}

export async function sendGuest24HourReminder(args: {
  guestId: string | null
  guestEmail: string | null
  listingTitle: string
  sessionDate: string | null
  startTime: string | null
  endTime: string | null
  accessType: string | null
  accessTiming?: string | null
  bookingId: string
}) {
  return sendPreArrivalReminderEmail({
    guestId: args.guestId,
    guestEmail: args.guestEmail,
    guestFirstName: null,
    hostFirstName: null,
    listingTitle: args.listingTitle,
    sessionDate: args.sessionDate,
    startTime: args.startTime,
    endTime: args.endTime,
    accessType: args.accessType,
    accessTiming: args.accessTiming ?? null,
    accessCode: null,
    entryInstructions: null,
    bookingId: args.bookingId,
  })
}

export async function sendHost24HourReminder(args: {
  hostId: string | null
  hostEmail: string | null
  guestName: string | null
  listingTitle: string
  startTime: string | null
  endTime: string | null
  sessionDate: string | null
  accessType: string | null
  bookingId: string
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }
  const accessType = normalizeAccessType(args.accessType)
  const startLabel = formatBookingWindow(args.sessionDate, args.startTime, args.endTime)
  const accessLine =
    accessType === "host_onsite"
      ? `You're meeting this guest in person, so plan to be there at ${startLabel}.`
      : "We send your guest the entry details automatically. Just have the sauna clean and ready."

  return sendThrmlLayoutEmail({
    to: args.hostEmail,
    subject: `Tomorrow: a guest at ${args.listingTitle}`,
    userId: args.hostId ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: "A quick reminder to get your sauna ready",
      kicker: "Reminder",
      title: "You have a guest tomorrow.",
      summary: [
        { label: "Guest", value: args.guestName ?? "Guest" },
        { label: "Sauna", value: args.listingTitle },
        { label: "Date & time", value: startLabel },
      ],
      paragraphs: [accessLine],
      cta: { label: "View booking", href: hostBookingUrl(args.bookingId) },
    },
  })
}

export async function sendHostTwoHourReminder(args: {
  hostId: string | null
  hostEmail: string | null
  guestName: string | null
  listingTitle: string
  sessionDate: string | null
  startTime: string | null
  endTime: string | null
  accessType: string | null
  bookingId: string
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }
  const accessType = normalizeAccessType(args.accessType)
  const when = formatBookingWindow(args.sessionDate, args.startTime, args.endTime)
  const accessLine =
    accessType === "host_onsite"
      ? `You're meeting this guest in person, so plan to be there at ${when}.`
      : "We've sent your guest the entry details, so there's nothing to send."
  const preheatLine =
    "Most saunas take 45 to 60 minutes to heat, and wood-fired ones can take longer. Now is a good time to start, so it's ready when your guest arrives."

  return sendThrmlLayoutEmail({
    to: args.hostEmail,
    subject: `In 2 hours: a guest at ${args.listingTitle}`,
    userId: args.hostId ?? null,
    push: { title: "Time to heat the sauna", body: `Your guest arrives at ${when}.`, url: hostBookingUrl(args.bookingId) },
    preferenceKey: "new_booking",
    layout: {
      preview: "Time to start heating your sauna",
      kicker: "Starting soon",
      title: "Your guest arrives in about 2 hours.",
      summary: [
        { label: "Guest", value: args.guestName ?? "Guest" },
        { label: "Sauna", value: args.listingTitle },
        { label: "Date & time", value: when },
      ],
      paragraphs: [preheatLine, accessLine],
      cta: { label: "View booking", href: hostBookingUrl(args.bookingId) },
    },
  })
}

/** Guest reminder about 2 hours before the session. Sent by the notifications tick. */
export async function sendGuestStartingSoonEmail(args: {
  guestId: string | null
  guestEmail: string | null
  guestName: string | null
  listingTitle: string
  sessionDate: string | null
  startTime: string | null
  endTime: string | null
  address: string | null
  accessType: string | null
  accessDetailsSent: boolean
  onsiteContactName: string | null
  onsiteContactPhone: string | null
  bookingId: string
}) {
  if (!args.guestEmail) return { sent: false, error: "Missing guest email" }
  const accessType = normalizeAccessType(args.accessType)
  const when = formatBookingWindow(args.sessionDate, args.startTime, args.endTime)
  const accessLine =
    accessType === "host_onsite"
      ? "Your host will meet you when you arrive."
      : args.accessDetailsSent
        ? "Your entry details are in your earlier email and under Bookings."
        : "Your entry details are on their way and will also show under Bookings."
  const contactLine =
    args.onsiteContactName && args.onsiteContactPhone
      ? `Need help finding it? Call ${args.onsiteContactName} at ${args.onsiteContactPhone}.`
      : "Running late or can't find it? Message your host from your booking."

  const summary: SummaryRow[] = [
    { label: "Sauna", value: args.listingTitle },
    { label: "Date & time", value: when },
  ]
  if (args.address) summary.push({ label: "Address", value: args.address })

  return sendThrmlLayoutEmail({
    to: args.guestEmail,
    subject: `In 2 hours: your session at ${args.listingTitle}`,
    userId: args.guestId ?? null,
    push: { title: "Your session starts soon", body: `${args.listingTitle}, ${when}`, url: `${APP_URL}/dashboard/bookings` },
    preferenceKey: "new_booking",
    layout: {
      preview: "Here's what you need for today",
      kicker: "Starting soon",
      title: "Your session starts in about 2 hours.",
      greeting: `Hi ${firstName(args.guestName)},`,
      summary,
      paragraphs: [accessLine, "Drink some water beforehand and bring a towel if your host doesn't provide one.", contactLine],
      cta: { label: "View booking", href: `${APP_URL}/dashboard/bookings` },
    },
  })
}

export async function sendPostSessionReviewRequestEmail(args: {
  guestId: string | null
  guestEmail: string | null
  guestFirstName: string | null
  listingTitle: string
  bookingId: string
}) {
  if (!args.guestEmail) return { sent: false, error: "Missing guest email" }

  return sendThrmlLayoutEmail({
    to: args.guestEmail,
    subject: `How was your session at ${args.listingTitle}?`,
    userId: args.guestId ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: `How was your session at ${args.listingTitle}?`,
      kicker: "Review request",
      title: "How was your session?",
      summary: [
        { label: "Sauna", value: args.listingTitle },
        { label: "Rate your session", value: "⭐ ⭐ ⭐ ⭐ ⭐" },
      ],
      paragraphs: [
        "A quick review helps other guests choose and helps your host improve. It takes about 30 seconds.",
      ],
      cta: { label: "Leave a review", href: `${APP_URL}/review/${args.bookingId}` },
    },
  })
}

export async function sendGuestReviewRequest(args: {
  guestId: string | null
  guestEmail: string | null
  guestFirstName: string | null
  listingTitle: string
  bookingId: string
}) {
  return sendPostSessionReviewRequestEmail(args)
}

export async function sendHostGuestReviewRequestEmail(args: {
  hostId: string | null
  hostEmail: string | null
  hostFirstName: string | null
  guestFullName: string | null
  listingTitle: string
  bookingId: string
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }
  const guestLabel = (args.guestFullName ?? "your guest").trim() || "your guest"
  const guestFirstName = guestLabel.split(" ")[0] ?? "your guest"

  return sendThrmlLayoutEmail({
    to: args.hostEmail,
    subject: `How was ${guestFirstName} as a guest?`,
    userId: args.hostId ?? null,
    push: true,
    preferenceKey: "new_review",
    layout: {
      preview: `Rate ${guestFirstName} after their session`,
      kicker: "Guest rating",
      title: `How was ${guestFirstName} as a guest?`,
      summary: [
        { label: "Guest", value: guestLabel },
        { label: "Sauna", value: args.listingTitle },
        { label: "Your rating", value: "⭐ ⭐ ⭐ ⭐ ⭐" },
      ],
      paragraphs: [
        "A quick star rating helps other hosts know what to expect. Any notes you add are only visible to hosts.",
      ],
      cta: { label: "Rate your guest", href: `${APP_URL}/review-guest/${args.bookingId}` },
      footnote: `Something go wrong during the visit? You can report it privately for 7 days: ${APP_URL}/report/${args.bookingId}`,
    },
  })
}

export async function sendHostBookingRequestEmail(booking: BookingRequestEmailPayload) {
  if (!booking.host_email) return { sent: false, error: "Missing host email" }
  const title = booking.listing_title ?? "Your listing"
  const dateLabel = formatLongDate(booking.session_date)
  const timeLabel = formatTimeRange(booking.session_date, booking.start_time, booking.end_time)
  const deadlineLabel = formatDateTime(booking.confirmation_deadline)
  const bookingUrl = `${APP_URL}/dashboard/listings?highlight=${booking.booking_id}`
  const subject = `New booking request: ${title}`

  return sendThrmlLayoutEmail({
    to: booking.host_email,
    subject,
    userId: booking.host_id ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: subject,
      kicker: "Booking request",
      title: "You have a new booking request.",
      greeting: `Hi ${firstName(booking.host_name)},`,
      summary: [
        { label: "Sauna", value: title },
        { label: "Guest", value: booking.guest_name ?? "Guest" },
        { label: "Date", value: dateLabel },
        { label: "Time", value: timeLabel },
        { label: "Guests", value: String(Number(booking.guest_count ?? 1)) },
        { label: "You'd receive", value: formatMoney(Number(booking.host_payout ?? 0)) },
      ],
      paragraphs: [
        `Please respond by ${deadlineLabel}. If you don't, the request expires and your guest isn't charged.`,
      ],
      cta: { label: "Confirm booking", href: bookingUrl },
    },
  })
}

export async function sendHostBookingRequestReminderEmail(
  booking: BookingRequestEmailPayload & { urgency: "24h" | "12h" | "2h" }
) {
  if (!booking.host_email) return { sent: false, error: "Missing host email" }
  const title = booking.listing_title ?? "Your listing"
  const dateLabel = formatLongDate(booking.session_date)
  const timeLabel = formatTimeRange(booking.session_date, booking.start_time, booking.end_time)
  const deadlineLabel = formatDateTime(booking.confirmation_deadline)
  const bookingUrl = `${APP_URL}/dashboard/listings?highlight=${booking.booking_id}`
  const urgencyLine =
    booking.urgency === "2h"
      ? "This request expires in about 2 hours."
      : booking.urgency === "12h"
        ? "This request still needs your answer."
        : "This request expires within a day."
  const subjectPrefix =
    booking.urgency === "2h" ? "Expiring soon" : booking.urgency === "12h" ? "Reminder" : "Within a day"
  const subject = `${subjectPrefix}: a booking request for ${title}`

  return sendThrmlLayoutEmail({
    to: booking.host_email,
    subject,
    userId: booking.host_id ?? null,
    push: true,
    preferenceKey: "new_booking",
    layout: {
      preview: subject,
      kicker: "Booking request",
      title: urgencyLine,
      greeting: `Hi ${firstName(booking.host_name)},`,
      summary: [
        { label: "Sauna", value: title },
        { label: "Guest", value: booking.guest_name ?? "Guest" },
        { label: "Date", value: dateLabel },
        { label: "Time", value: timeLabel },
        { label: "Guests", value: String(Number(booking.guest_count ?? 1)) },
        { label: "You'd receive", value: formatMoney(Number(booking.host_payout ?? 0)) },
      ],
      paragraphs: [`Respond by ${deadlineLabel} to keep this booking.`],
      cta: { label: "Confirm booking", href: bookingUrl },
    },
  })
}

export async function sendGuestBookingRequestReceivedEmail(booking: BookingRequestEmailPayload) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "Your session"
  const dateLabel = formatLongDate(booking.session_date)
  const timeLabel = formatTimeRange(booking.session_date, booking.start_time, booking.end_time)
  const deadlineLabel = formatDateTime(booking.confirmation_deadline)
  const bookingUrl = `${APP_URL}/dashboard/bookings`
  const subject = `Request sent: ${title}`

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject,
    userId: booking.guest_id ?? null,
    preferenceKey: "new_booking",
    layout: {
      preview: subject,
      kicker: "Request sent",
      title: "Your request is with the host.",
      greeting: `Hi ${firstName(booking.guest_name)},`,
      summary: [
        { label: "Sauna", value: title },
        { label: "Host", value: firstName(booking.host_name, "your host") },
        { label: "Date", value: dateLabel },
        { label: "Time", value: timeLabel },
        { label: "Guests", value: String(Number(booking.guest_count ?? 1)) },
        { label: "Total", value: formatMoney(Number(booking.total_charged ?? 0)) },
      ],
      paragraphs: [
        "We've placed a hold on your card. You're only charged if the host confirms.",
        `You'll hear back by ${deadlineLabel}.`,
      ],
      cta: { label: "View request", href: bookingUrl },
    },
  })
}

export async function sendGuestBookingRequestDeclinedEmail(booking: BookingRequestEmailPayload) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "your session"
  const dateLabel = formatLongDate(booking.session_date)
  const exploreUrl = `${APP_URL}/explore?service_type=${encodeURIComponent(booking.service_type ?? "sauna")}`
  const subject = `Request declined: ${title}`

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject,
    userId: booking.guest_id ?? null,
    push: true,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: subject,
      kicker: "Request declined",
      title: "Your host couldn't take this one.",
      greeting: `Hi ${firstName(booking.guest_name)},`,
      paragraphs: [
        `${firstName(booking.host_name, "Your host")} wasn't able to confirm your request for ${title} on ${dateLabel}.`,
        ...(booking.host_decline_reason ? [`Reason: ${booking.host_decline_reason}`] : []),
        "You weren't charged. The hold on your card is released, which takes 5 to 7 business days depending on your bank.",
      ],
      cta: { label: "Find another sauna", href: exploreUrl },
    },
  })
}

export async function sendGuestBookingRequestExpiredEmail(booking: BookingRequestEmailPayload) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "your session"
  const dateLabel = formatLongDate(booking.session_date)
  const exploreUrl = `${APP_URL}/explore?service_type=${encodeURIComponent(booking.service_type ?? "sauna")}`
  const subject = `Request expired: ${title}`

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject,
    userId: booking.guest_id ?? null,
    push: true,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: subject,
      kicker: "Request expired",
      title: "Your request expired.",
      greeting: `Hi ${firstName(booking.guest_name)},`,
      paragraphs: [
        `The host didn't respond to your request for ${title} on ${dateLabel} in time.`,
        "You weren't charged, and the hold on your card is released.",
      ],
      cta: { label: "Find another sauna", href: exploreUrl },
    },
  })
}

export async function sendGuestBookingPaymentCaptureFailedEmail(booking: BookingRequestEmailPayload) {
  if (!booking.guest_email) return { sent: false, error: "Missing guest email" }
  const title = booking.listing_title ?? "your session"
  const dateLabel = formatLongDate(booking.session_date)
  const subject = `We couldn't complete your booking: ${title}`

  return sendThrmlLayoutEmail({
    to: booking.guest_email,
    subject,
    userId: booking.guest_id ?? null,
    push: true,
    preferenceKey: "booking_cancelled",
    layout: {
      preview: subject,
      kicker: "Payment issue",
      title: "We couldn't complete your booking.",
      greeting: `Hi ${firstName(booking.guest_name)},`,
      paragraphs: [
        `Your booking for ${title} on ${dateLabel} didn't go through because the payment couldn't be completed.`,
        "You weren't charged. You can book again with another card.",
      ],
      cta: { label: "Book again", href: `${APP_URL}/listings/${booking.listing_id ?? ""}` },
    },
  })
}

function summaryFromLines(lines: string[]): SummaryRow[] {
  const rows: SummaryRow[] = []
  for (const line of lines) {
    const colon = line.indexOf(": ")
    if (colon > 0) {
      rows.push({ label: line.slice(0, colon), value: line.slice(colon + 2) })
    } else {
      rows.push({ label: "Note", value: line })
    }
  }
  return rows
}

async function sendSessionReminderEmail(params: {
  to: string
  subject: string
  userId: string | null
  preview: string
  greeting: string
  title: string
  listingTitle: string
  lines: string[]
  ctaLabel: string
  ctaUrl: string
}) {
  return sendThrmlLayoutEmail({
    to: params.to,
    subject: params.subject,
    userId: params.userId,
    preferenceKey: "new_booking",
    layout: {
      preview: params.preview,
      kicker: "Today",
      title: params.title,
      greeting: params.greeting,
      summary: [{ label: "Sauna", value: params.listingTitle }, ...summaryFromLines(params.lines)],
      cta: { label: params.ctaLabel, href: params.ctaUrl },
    },
  })
}

export async function sendHostOnsiteReminder(args: {
  hostId: string
  hostEmail: string | null
  hostName: string | null
  bookingId: string
  listingTitle: string
  guestName: string | null
  startTimeLabel: string
  accessInstructions: string | null
}) {
  if (!args.hostEmail) return { sent: false, error: "Missing host email" }
  const subject = `Today: a guest at ${args.listingTitle}`
  return sendSessionReminderEmail({
    to: args.hostEmail,
    subject,
    userId: args.hostId,
    preview: `${args.guestName ?? "Your guest"} arrives at ${args.startTimeLabel}`,
    greeting: `Hi ${firstName(args.hostName, "there")},`,
    title: "You have a guest today.",
    listingTitle: args.listingTitle,
    lines: [
      `${args.guestName ?? "Your guest"} arrives today.`,
      `Arrival: ${args.startTimeLabel}`,
      args.accessInstructions
        ? `Arrival notes: ${args.accessInstructions}`
        : "Plan to be there to welcome them.",
    ],
    ctaLabel: "View booking",
    ctaUrl: hostBookingUrl(args.bookingId),
  })
}

export async function sendGuestOnsiteReminder(args: {
  guestId: string | null
  to: string | null
  guestName: string | null
  listingTitle: string
  address: string
  accessInstructions: string | null
  onsiteContactName: string | null
  onsiteContactPhone: string | null
  startTimeLabel: string
  endTimeLabel: string
  bookingId: string
}) {
  if (!args.to) return { sent: false, error: "Missing guest email" }
  const subject = `Today: your session at ${args.listingTitle}`
  const contactLine =
    args.onsiteContactName && args.onsiteContactPhone
      ? `Need help finding it? Call ${args.onsiteContactName} at ${args.onsiteContactPhone}.`
      : null
  return sendSessionReminderEmail({
    to: args.to,
    subject,
    userId: args.guestId ?? null,
    preview: "Here's everything you need for today",
    greeting: `Hi ${firstName(args.guestName)},`,
    title: "Your session is today.",
    listingTitle: args.listingTitle,
    lines: [
      `Address: ${args.address}`,
      `Time: ${args.startTimeLabel} to ${args.endTimeLabel}`,
      "Your host will meet you when you arrive.",
      ...(args.accessInstructions ? [`Entry notes: ${args.accessInstructions}`] : []),
      ...(contactLine ? [contactLine] : []),
    ],
    ctaLabel: "View booking",
    ctaUrl: `${APP_URL}/dashboard/bookings`,
  })
}

export async function sendGuestEntryInstructionsEmail(args: {
  guestId: string | null
  to: string | null
  guestName: string | null
  listingTitle: string
  address: string
  accessInstructions: string
  startTimeLabel: string
  endTimeLabel: string
  bookingId: string
}) {
  if (!args.to) return { sent: false, error: "Missing guest email" }
  const subject = `Today: your session at ${args.listingTitle}`
  return sendSessionReminderEmail({
    to: args.to,
    subject,
    userId: args.guestId ?? null,
    preview: "Here's everything you need for today",
    greeting: `Hi ${firstName(args.guestName)},`,
    title: "Your session is today.",
    listingTitle: args.listingTitle,
    lines: [
      `Address: ${args.address}`,
      `Time: ${args.startTimeLabel} to ${args.endTimeLabel}`,
      `Entry instructions: ${args.accessInstructions}`,
    ],
    ctaLabel: "View booking",
    ctaUrl: `${APP_URL}/dashboard/bookings`,
  })
}

export { sendCreditGrantedEmail } from "@/lib/emails/credit-granted"
