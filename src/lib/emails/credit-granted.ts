import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"

const APP_URL = THRML_APP_URL

function formatUsd(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100)
}

export async function sendCreditGrantedEmail(args: {
  to: string
  userId: string
  amountCents: number
  reason: string
}) {
  const amountLabel = formatUsd(args.amountCents)

  return sendThrmlLayoutEmail({
    to: args.to,
    subject: "You have new thrml credit",
    userId: args.userId,
    preferenceKey: "credit_grants",
    layout: {
      preview: `${amountLabel} in thrml credit, ready for your next booking`,
      kicker: "Account credit",
      title: "You have credit to use.",
      creditHighlight: {
        headline: amountLabel,
        subline: args.reason.trim(),
      },
      paragraphs: [
        "It's in your thrml account. At checkout, turn on \"Apply account credit\" to use it, along with any referral balance, on eligible bookings.",
      ],
      cta: { label: "Find a sauna", href: `${APP_URL}/explore` },
    },
  })
}
