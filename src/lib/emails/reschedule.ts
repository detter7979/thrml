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
    return {
      preview: `${title}: ${newWhen}`,
      kicker: "Rescheduled",
      title: "Your session has a new time.",
      paragraphs: [`${mover} moved the session at ${title}.`],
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
