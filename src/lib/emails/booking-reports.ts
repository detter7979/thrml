import { adminAlertEmail } from "@/lib/emails/host-applications"
import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"

export async function sendAdminBookingReportEmail(args: {
  reportId: string
  bookingId: string
  kindLabel: string
  details: string
  photoCount: number
}) {
  return sendThrmlLayoutEmail({
    to: adminAlertEmail(),
    subject: `Host report: ${args.kindLabel}`,
    layout: {
      preview: "A host reported a problem with a guest",
      kicker: "Trust & safety",
      title: `A host reported: ${args.kindLabel}`,
      summary: [
        { label: "Booking", value: args.bookingId.slice(0, 8) },
        { label: "Photos", value: String(args.photoCount) },
      ],
      paragraphs: [args.details.slice(0, 600)],
      cta: { label: "Review in admin", href: `${THRML_APP_URL}/admin/trust` },
    },
  })
}
