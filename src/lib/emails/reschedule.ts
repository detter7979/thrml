import { formatBookingTime } from "@/lib/emails/send"
import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"

const APP_URL = THRML_APP_URL

function sessionSummary(
  sessionDate: string | null,
  startTime: string | null,
  endTime: string | null
): string {
  if (!sessionDate || !startTime || !endTime) return "Time TBD"
  return formatBookingTime(`${sessionDate}T${startTime}`, `${sessionDate}T${endTime}`)
}

export async function sendBookingRescheduledEmails(args: {
  booking: Record<string, unknown>
  listingTitle: string
  guestEmail: string | null
  hostEmail: string | null
  requestedBy: "guest" | "host"
  previousSessionDate: string | null
  previousStartTime: string | null
  previousEndTime: string | null
  /** The guest asked and the host approved: word it as an approval, not a move by one side. */
  approvedByHost?: boolean
}) {
  const bookingId = String(args.booking.id ?? "")
  const newWhen = sessionSummary(
    args.booking.session_date as string | null,
    args.booking.start_time as string | null,
    args.booking.end_time as string | null
  )
  const oldWhen = sessionSummary(args.previousSessionDate, args.previousStartTime, args.previousEndTime)
  const title = args.listingTitle
  const bookingUrl = `${APP_URL}/dashboard/bookings?booking=${encodeURIComponent(bookingId)}`
  const subject = `Rescheduled: ${title}`

  // Each side gets its own wording: "You moved..." for whoever rescheduled, "Your host/guest
  // moved..." for the other person.
  const layoutFor = (recipient: "guest" | "host") => {
    const byRecipient = args.requestedBy === recipient
    const mover = byRecipient ? "You" : args.requestedBy === "host" ? "Your host" : "Your guest"
    const line = args.approvedByHost
      ? recipient === "guest"
        ? `Your host approved your new time at ${title}.`
        : `You approved your guest's new time at ${title}.`
      : `${mover} moved the session at ${title}.`
    return {
      preview: `${title}: ${newWhen}`,
      kicker: args.approvedByHost ? "Reschedule approved" : "Rescheduled",
      title: "Your session has a new time.",
      paragraphs: [line],
      summary: [
        { label: "Was", value: oldWhen },
        { label: "Now", value: newWhen },
      ],
      cta: {
        label: "View booking",
        href:
          recipient === "host"
            ? `${APP_URL}/dashboard/listings?booking=${encodeURIComponent(bookingId)}`
            : bookingUrl,
      },
    }
  }

  const sends: Promise<unknown>[] = []
  if (args.guestEmail) {
    sends.push(
      sendThrmlLayoutEmail({ to: args.guestEmail, subject, layout: layoutFor("guest"), preferenceKey: "new_booking" })
    )
  }
  if (args.hostEmail) {
    sends.push(
      sendThrmlLayoutEmail({ to: args.hostEmail, subject, layout: layoutFor("host"), preferenceKey: "new_booking" })
    )
  }
  await Promise.allSettled(sends)
}

type SessionTimes = { sessionDate: string; startTime: string; endTime: string }

function when(times: SessionTimes) {
  return sessionSummary(times.sessionDate, times.startTime, times.endTime)
}

function formatDeadline(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "within 24 hours"
  return date.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

/** A guest asked to move a booking on a request-to-book sauna: ask the host, tell the guest it's sent. */
export async function sendRescheduleRequestEmails(args: {
  bookingId: string
  listingTitle: string
  guestEmail: string | null
  guestId: string
  hostEmail: string | null
  hostId: string
  guestFirstName: string
  current: SessionTimes
  proposed: SessionTimes
  reason: string | null
  expiresAt: string
}) {
  const hostUrl = `${APP_URL}/dashboard/listings?booking=${encodeURIComponent(args.bookingId)}`
  const guestUrl = `${APP_URL}/dashboard/bookings?booking=${encodeURIComponent(args.bookingId)}`
  const deadline = formatDeadline(args.expiresAt)
  const summary = [
    { label: "Booked for", value: when(args.current) },
    { label: "Asking for", value: when(args.proposed) },
  ]

  const sends: Promise<unknown>[] = []
  if (args.hostEmail) {
    sends.push(
      sendThrmlLayoutEmail({
        to: args.hostEmail,
        subject: `${args.guestFirstName} asked for a new time: ${args.listingTitle}`,
        userId: args.hostId,
        preferenceKey: "new_booking",
        push: { title: "New time requested", body: `${args.guestFirstName} asked to move their session.`, url: hostUrl },
        layout: {
          preview: `${args.guestFirstName} would like to move their session at ${args.listingTitle}`,
          kicker: "Reschedule request",
          title: `${args.guestFirstName} asked for a new time.`,
          summary,
          paragraphs: [
            `We're holding the new time for you. Approve it and the booking moves, or decline and it stays where it is. Please answer by ${deadline}; after that the request lapses and the original time stands.`,
          ],
          ...(args.reason ? { note: { label: `Note from ${args.guestFirstName}`, body: args.reason } } : {}),
          cta: { label: "Review request", href: hostUrl },
        },
      })
    )
  }
  if (args.guestEmail) {
    sends.push(
      sendThrmlLayoutEmail({
        to: args.guestEmail,
        subject: `New time requested: ${args.listingTitle}`,
        userId: args.guestId,
        preferenceKey: "new_booking",
        layout: {
          preview: `Your host will confirm the new time for ${args.listingTitle}`,
          kicker: "Request sent",
          title: "We asked your host about the new time.",
          summary,
          paragraphs: [
            `Your booking stays at the original time until your host approves. We're holding the new time for you meanwhile, and we'll email you as soon as they answer.`,
          ],
          cta: { label: "View booking", href: guestUrl },
        },
      })
    )
  }
  await Promise.allSettled(sends)
}

/** The host declined, or never answered: the guest keeps the original time. */
export async function sendRescheduleDecisionEmail(args: {
  bookingId: string
  guestId: string
  guestEmail: string | null
  hostFirstName: string
  listingTitle: string
  outcome: "declined" | "expired"
  current: SessionTimes
  proposed: SessionTimes
}) {
  if (!args.guestEmail) return
  const guestUrl = `${APP_URL}/dashboard/bookings?booking=${encodeURIComponent(args.bookingId)}`
  const declined = args.outcome === "declined"
  await sendThrmlLayoutEmail({
    to: args.guestEmail,
    subject: declined
      ? `Your original time stands: ${args.listingTitle}`
      : `Your reschedule request lapsed: ${args.listingTitle}`,
    userId: args.guestId,
    preferenceKey: "new_booking",
    push: true,
    layout: {
      preview: `Your session at ${args.listingTitle} stays at ${when(args.current)}`,
      kicker: declined ? "Reschedule declined" : "Request lapsed",
      title: "Your session keeps its original time.",
      summary: [
        { label: "Your session", value: when(args.current) },
        { label: "You asked for", value: when(args.proposed) },
      ],
      paragraphs: [
        declined
          ? `${args.hostFirstName} couldn't do the new time, so your booking stays as it was. You can ask for a different time from your bookings.`
          : `${args.hostFirstName} didn't answer in time, so your booking stays as it was. You can ask for a different time from your bookings, or message your host.`,
      ],
      cta: { label: "View booking", href: guestUrl },
    },
  })
}
