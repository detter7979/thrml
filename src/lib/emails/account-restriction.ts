import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"

function firstName(fullName: string | null | undefined) {
  const first = (fullName ?? "").trim().split(/\s+/)[0]
  return first || "there"
}

/** Sent when an admin restricts an account. Always gives the user a way to ask for a review. */
export async function sendAccountRestrictedEmail(args: { to: string; userId: string; fullName: string | null }) {
  return sendThrmlLayoutEmail({
    to: args.to,
    userId: args.userId,
    subject: "Your thrml account has been restricted",
    layout: {
      preview: "Your account is restricted. Reply if you think this is a mistake.",
      kicker: "Account update",
      title: `Hi ${firstName(args.fullName)}, your account has been restricted.`,
      paragraphs: [
        "After reviewing reports and activity on your account, we've restricted it under the thrml Terms of Service. While it's restricted you can't sign in, book, host or send messages, and any listings you host are paused.",
        "Bookings you already have are being reviewed individually, and we'll contact you about each one. Refunds owed to you under the cancellation policy aren't affected.",
        "If you think this is a mistake, reply to this email or write to hello@usethrml.com within 30 days. Tell us anything you'd like us to consider, and a person will review it and reply.",
      ],
      footnote: `Terms of Service: ${THRML_APP_URL}/terms`,
    },
  })
}

/** Sent when an admin lifts a restriction. */
export async function sendAccountRestoredEmail(args: { to: string; userId: string; fullName: string | null }) {
  return sendThrmlLayoutEmail({
    to: args.to,
    userId: args.userId,
    subject: "Your thrml account has been restored",
    layout: {
      preview: "Your account is active again.",
      kicker: "Account update",
      title: `Hi ${firstName(args.fullName)}, your account is active again.`,
      paragraphs: [
        "We've reviewed your account and lifted the restriction. You can sign in, book and message as usual, and any listings that were paused because of the restriction are live again.",
        "Thanks for your patience while we looked into it.",
      ],
      cta: { label: "Go to thrml", href: THRML_APP_URL },
      footnote: "Questions? Email hello@usethrml.com.",
    },
  })
}
