import { getOrCreateConversation } from "@/lib/messaging/conversations"
import { render } from "@react-email/render"

import AccessCodeEmail from "../../../emails/AccessCodeEmail"
import { renderThrmlEmailPair } from "@/lib/emails/render-layout"
import { resolveResendFrom, sendEmail } from "@/lib/emails/send"
import { ACCESS_TYPES, resolveInstructions } from "@/lib/constants/access-types"
import { resolveHouseRules } from "@/lib/constants/default-house-rules"
import { createAdminClient } from "@/lib/supabase/admin"

type BookingForAccess = {
  id: string
  guest_id: string
  host_id: string
  listing_id: string
  session_date: string | null
  start_time: string | null
  duration_hours: number | null
  access_code: string | null
  access_code_sent_at?: string | null
}

type ListingForAccess = {
  id: string
  host_id: string
  title: string | null
  access_type: string | null
  access_code_template: string | null
  access_instructions: string | null
  access_code_send_timing: string | null
  house_rules?: string[] | null
  house_rules_custom?: string | null
}

type ProfileForAccess = {
  id: string
  full_name: string | null
}

function isMissingColumnError(message: string) {
  const normalized = message.toLowerCase()
  return (
    (normalized.includes("column") && normalized.includes("does not exist")) ||
    (normalized.includes("could not find") &&
      normalized.includes("column") &&
      normalized.includes("schema cache"))
  )
}

function firstName(fullName: string | null | undefined, fallback = "there") {
  const normalized = (fullName ?? "").trim()
  if (!normalized) return fallback
  return normalized.split(" ")[0] ?? fallback
}

function formatDate(date: string | null) {
  if (!date) return "your session date"
  const parsed = new Date(`${date}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return "your session date"
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(parsed)
}

function formatTime(date: string | null, time: string | null) {
  if (!date || !time) return "your session time"
  const parsed = new Date(`${date}T${time}`)
  if (Number.isNaN(parsed.getTime())) return "your session time"
  return parsed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

function formatDuration(durationHours: number | null) {
  const hours = Number(durationHours ?? 1)
  if (!Number.isFinite(hours) || hours <= 0) return "60 minutes"
  const minutes = Math.round(hours * 60)
  return `${minutes} minutes`
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

async function ensureConversationId(params: {
  bookingId: string
  listingId: string
  guestId: string
  hostId: string
}) {
  return getOrCreateConversation(createAdminClient(), {
    guestId: params.guestId,
    hostId: params.hostId,
    listingId: params.listingId,
    bookingId: params.bookingId,
  })
}

/**
 * Emails and messages the guest how to get in.
 *
 * Pass `once` from anything automatic. Approving a request runs this from the approval and again
 * from the payment webhook a moment later, so automatic sends claim the booking first and only
 * one goes out. Hosts pressing "send" leave it off so they can resend.
 */
export async function sendAccessCode(
  bookingId: string,
  options: { once?: boolean } = {}
): Promise<{ sent: boolean; alreadySent?: boolean; error?: string }> {
  if (!options.once) return deliverAccessCode(bookingId)

  const admin = createAdminClient()
  const { data: claimed, error: claimError } = await admin
    .from("bookings")
    .update({ access_code_sent: true, access_code_sent_at: new Date().toISOString() })
    .eq("id", bookingId)
    .is("access_code_sent_at", null)
    .select("id")
    .maybeSingle()
  if (claimError) return { sent: false, error: claimError.message }
  if (!claimed) return { sent: true, alreadySent: true }

  const result = await deliverAccessCode(bookingId, { firstSend: true })
  if (!result.sent) {
    // Let the next daily run try again.
    await admin
      .from("bookings")
      .update({ access_code_sent: false, access_code_sent_at: null })
      .eq("id", bookingId)
  }
  return result
}

async function deliverAccessCode(
  bookingId: string,
  options: { firstSend?: boolean } = {}
): Promise<{ sent: boolean; error?: string }> {
  try {
    const admin = createAdminClient()
    const bookingSelectCandidates = [
      "id, guest_id, host_id, listing_id, session_date, start_time, duration_hours, access_code, access_code_sent_at",
      "id, guest_id, host_id, listing_id, session_date, start_time, duration_hours, access_code",
    ] as const
    let bookingRaw: Record<string, unknown> | null = null
    let bookingError: string | null = null
    for (const select of bookingSelectCandidates) {
      const attempt = await admin.from("bookings").select(select).eq("id", bookingId).maybeSingle()
      if (!attempt.error) {
        bookingRaw = attempt.data as Record<string, unknown> | null
        bookingError = null
        break
      }
      bookingError = attempt.error.message
      if (!isMissingColumnError(attempt.error.message)) break
    }
    if (bookingError || !bookingRaw) {
      return { sent: false, error: bookingError ?? "Booking not found" }
    }

    const booking = bookingRaw as BookingForAccess

    const [listingResult, { data: guestProfile }, { data: hostProfile }, guestAuth] =
      await Promise.all([
        (async () => {
          const listingSelectCandidates = [
            "id, host_id, title, access_type, access_code_template, access_instructions, access_code_send_timing, house_rules, house_rules_custom",
            "id, host_id, title, access_type, access_code_template, access_instructions, access_code_send_timing, house_rules",
            "id, host_id, title, access_type, access_code_template, access_instructions, access_code_send_timing",
          ] as const
          let data: Record<string, unknown> | null = null
          let error: string | null = null
          for (const select of listingSelectCandidates) {
            const attempt = await admin.from("listings").select(select).eq("id", booking.listing_id).maybeSingle()
            if (!attempt.error) {
              data = attempt.data as Record<string, unknown> | null
              error = null
              break
            }
            error = attempt.error.message
            if (!isMissingColumnError(attempt.error.message)) break
          }
          return { data, error }
        })(),
        admin.from("profiles").select("id, full_name").eq("id", booking.guest_id).maybeSingle(),
        admin.from("profiles").select("id, full_name").eq("id", booking.host_id).maybeSingle(),
        admin.auth.admin.getUserById(booking.guest_id),
      ])

    const listing = listingResult.data as ListingForAccess | null
    if (listingResult.error || !listing) return { sent: false, error: listingResult.error ?? "Listing not found" }

    const accessTypeKey = (listing.access_type ?? "code") as keyof typeof ACCESS_TYPES
    const accessConfig = ACCESS_TYPES[accessTypeKey] ?? ACCESS_TYPES.code
    const resolvedCode = booking.access_code ?? listing.access_code_template ?? null

    if (accessConfig.supportsCode && !resolvedCode) {
      console.warn("[access-code] no code configured", { bookingId, listingId: listing.id })
      await alertMissingAccessCode(admin, booking, listing)
      return { sent: false, error: "No code configured" }
    }

    const guest = guestProfile as ProfileForAccess | null
    const host = hostProfile as ProfileForAccess | null
    const guestEmail = guestAuth.data.user?.email ?? null
    if (!guestEmail) return { sent: false, error: "Guest email missing" }

    const dateLabel = formatDate(booking.session_date)
    const timeLabel = formatTime(booking.session_date, booking.start_time)
    const guestFirstName = firstName(guest?.full_name)
    const hostFirstName = firstName(host?.full_name, "your host")
    const durationLabel = formatDuration(booking.duration_hours)

    const instructionsTemplate = listing.access_instructions?.trim() || "Your host will share access details."
    const resolvedInstructions = resolveInstructions(instructionsTemplate, {
      code: resolvedCode,
      date: dateLabel,
      time: timeLabel,
      guestName: guestFirstName,
      duration: durationLabel,
    })
    const { rules, custom, isDefault } = resolveHouseRules(
      Array.isArray(listing.house_rules) ? listing.house_rules : null,
      listing.house_rules_custom ?? null
    )
    const bookingUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/dashboard/bookings`
    const wasAlreadySent = !options.firstSend && Boolean(booking.access_code_sent_at)
    const subject = `How to get in: ${listing.title ?? "your sauna"} on ${dateLabel}`
    const html = await render(
      AccessCodeEmail({
        preview: subject,
        guestFirstName,
        listingTitle: listing.title ?? "Your booking",
        dateTimeLabel: `${dateLabel} · ${timeLabel} · ${durationLabel}`,
        accessCode: resolvedCode,
        showAccessCode: Boolean(accessConfig.supportsCode && resolvedCode),
        entryInstructions: resolvedInstructions,
        houseRules: rules,
        customRulesNote: custom,
        isDefaultRules: isDefault,
        hostFirstName,
        bookingUrl,
        appUrl: process.env.NEXT_PUBLIC_APP_URL,
      })
    )
    const text = [
      `Hi ${guestFirstName},`,
      "",
      "Here's how to get in for your session.",
      `${listing.title ?? "Your booking"}`,
      `${dateLabel} · ${timeLabel} · ${durationLabel}`,
      accessConfig.supportsCode && resolvedCode ? `Your access code: ${resolvedCode}` : null,
      "",
      `Entry instructions: ${resolvedInstructions}`,
      "",
      "HOUSE RULES",
      ...rules.map((rule, index) => `${index + 1}. ${rule}`),
      custom ? `Additional notes: ${custom}` : null,
      "",
      `View booking: ${bookingUrl}`,
      `Questions? Message ${hostFirstName} directly in the app.`,
    ]
      .filter(Boolean)
      .join("\n")

    const emailResult = await sendEmail({
      to: guestEmail,
      subject,
      html,
      text,
      userId: booking.guest_id,
      preferenceKey: "new_booking",
    })
    if (!emailResult.sent) return { sent: false, error: emailResult.error ?? "Email send failed" }

    if (!wasAlreadySent) {
      const conversationId = await ensureConversationId({
        bookingId: booking.id,
        listingId: booking.listing_id,
        guestId: booking.guest_id,
        hostId: booking.host_id,
      })

      const messageRules = rules.slice(0, 5)
      const hasOverflowRules = rules.length > 5
      // The instructions only carry the code when the host wrote {code} in them, so state it
      // on its own line unless it already appears.
      const codeLine =
        accessConfig.supportsCode && resolvedCode && !resolvedInstructions.includes(resolvedCode)
          ? `Your access code: ${resolvedCode}`
          : null
      const messageParts = [
        `Here's how to get in on ${dateLabel} at ${timeLabel}.`,
        "",
        codeLine,
        codeLine ? "" : null,
        resolvedInstructions,
        "",
        "House rules:",
        ...messageRules.map((rule) => `• ${rule}`),
        custom ? "" : null,
        custom ?? null,
        hasOverflowRules ? `View all rules on your booking page: ${bookingUrl}` : null,
      ]
        .filter((value): value is string => value !== null)
        .join("\n")
      // messages has no is_automated column; message_type marks it as automated.
      const insertAttempt = await admin.from("messages").insert({
        conversation_id: conversationId,
        sender_id: booking.host_id,
        body: messageParts,
        content: messageParts,
        message_type: "automated_access_instructions",
        booking_id: booking.id,
      })
      if (insertAttempt.error) {
        return { sent: false, error: insertAttempt.error.message }
      }
      await admin.from("conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conversationId)
    }
    const sentAtIso = new Date().toISOString()
    const updateSent = await admin
      .from("bookings")
      .update({ access_code_sent: true, access_code_sent_at: sentAtIso })
      .eq("id", booking.id)
    if (updateSent.error) {
      if (!isMissingColumnError(updateSent.error.message)) {
        return { sent: false, error: updateSent.error.message }
      }
      const updateSentAtOnly = await admin
        .from("bookings")
        .update({ access_code_sent_at: sentAtIso })
        .eq("id", booking.id)
      if (updateSentAtOnly.error && !isMissingColumnError(updateSentAtOnly.error.message)) {
        return { sent: false, error: updateSentAtOnly.error.message }
      }
    }

    return { sent: true }
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "Unknown error" }
  }
}

const APP_URL_FOR_ALERTS = process.env.NEXT_PUBLIC_APP_URL ?? "https://usethrml.com"

/**
 * A guest booked a code-entry listing that has no code, so they'd get no way in. Tell the host
 * (with a link to add it) and the thrml team, once per booking. Never throws.
 */
async function alertMissingAccessCode(
  admin: ReturnType<typeof createAdminClient>,
  booking: BookingForAccess,
  listing: ListingForAccess
) {
  try {
    const { data: row } = await admin.from("bookings").select("metadata").eq("id", booking.id).maybeSingle()
    const metadata = (row?.metadata as Record<string, unknown> | null) ?? {}
    if (metadata.access_missing_alerted_at) return
    await admin
      .from("bookings")
      .update({ metadata: { ...metadata, access_missing_alerted_at: new Date().toISOString() } })
      .eq("id", booking.id)

    const when = `${formatDate(booking.session_date)} at ${formatTime(booking.session_date, booking.start_time)}`
    const title = listing.title ?? "your sauna"
    const editUrl = `${APP_URL_FOR_ALERTS}/dashboard/listings/${listing.id}/edit`
    const hostAuth = await admin.auth.admin.getUserById(booking.host_id)
    const hostEmail = hostAuth.data.user?.email ?? null
    if (hostEmail) {
      const { html, text } = await renderThrmlEmailPair({
        preview: `Your guest needs the door code for ${title}`,
        kicker: "Action needed",
        title: "Add your door code so your guest can get in",
        paragraphs: [
          `A guest is booked at ${title} on ${when}, but the listing has no access code saved, so we couldn't send them entry details.`,
          "Add the code under Edit listing → Access. We'll send it to your guest automatically. If the session is soon, message them the code in thrml too.",
        ],
        cta: { label: "Add access code", href: editUrl },
      })
      await sendEmail({
        from: resolveResendFrom(),
        to: hostEmail,
        subject: `Action needed: add the door code for ${title}`,
        html,
        text,
        userId: booking.host_id,
      })
    }
    const ops = process.env.SUPPORT_EMAIL?.trim() || (process.env.NODE_ENV === "production" ? "hello@usethrml.com" : "")
    if (ops) {
      const { html, text } = await renderThrmlEmailPair({
        preview: "A booked listing has no access code",
        kicker: "Internal",
        title: "Guest booked a listing with no access code",
        paragraphs: [
          `${title} (${listing.id}) has code entry but no code. Booking ${booking.id} on ${when} got no access details.`,
          hostEmail ? `The host (${hostEmail}) was emailed to add one.` : "The host has no email on file.",
        ],
      })
      await sendEmail({ from: resolveResendFrom(), to: ops, subject: `[Ops] No access code: ${title}`, html, text })
    }
  } catch (error) {
    console.error("[access-code] missing-code alert failed", { bookingId: booking.id, error })
  }
}
