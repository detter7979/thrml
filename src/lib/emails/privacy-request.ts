import { sendThrmlLayoutEmail } from "@/lib/emails/transactional-send"

export async function sendPrivacyRequestConfirmationEmail(args: {
  userId: string | null
  email: string
  name: string
  ticketNumber: string
}): Promise<{ sent: boolean; error?: string }> {
  return sendThrmlLayoutEmail({
    to: args.email,
    subject: `We got your privacy request: ${args.ticketNumber}`,
    userId: args.userId,
    layout: {
      preview: `Reference ${args.ticketNumber}`,
      kicker: "Privacy",
      title: "We received your privacy request.",
      greeting: `Hi ${args.name},`,
      paragraphs: [
        `We received your privacy request and will respond within 30 days.`,
        `Reference: ${args.ticketNumber}`,
        "Before we share or delete anything, we'll confirm it's you using the email you gave us.",
      ],
    },
  })
}
