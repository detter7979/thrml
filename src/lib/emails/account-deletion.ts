import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"

export async function sendAccountDeletionRequestedEmail(args: {
  userId: string
  email: string
  firstName: string | null
  graceEndsAt: Date
  listingsPaused: number
}): Promise<{ sent: boolean; error?: string }> {
  const name = args.firstName ?? "there"
  const reopenUrl = `${THRML_APP_URL}/settings/delete-account`
  const graceLabel = args.graceEndsAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Los_Angeles",
  })

  return sendThrmlLayoutEmail({
    to: args.email,
    subject: "Your thrml account is closing",
    userId: args.userId,
    layout: {
      preview: `You can reopen it any time before ${graceLabel}`,
      kicker: "Account",
      title: `We're closing your account, ${name}.`,
      paragraphs: [
        `You can reopen it any time before ${graceLabel}. After that we remove your name, email, phone and photo, and it can't be undone.`,
        ...(args.listingsPaused > 0 ? ["Your listings are offline. They come back if you reopen your account."] : []),
        "Upcoming bookings aren't cancelled. If you have one, keep it or cancel it from your bookings page.",
        "We keep booking and payment records for up to 7 years where the law requires it.",
      ],
      cta: { label: "Reopen my account", href: reopenUrl },
      footnote: "Didn't ask for this? Reopen your account, then reply to this email.",
    },
  })
}

/** Sent when an admin reopens a closing account for its owner. */
export async function sendAccountReopenedEmail(args: {
  userId: string
  email: string
  firstName: string | null
  listingsRestored: number
}): Promise<{ sent: boolean; error?: string }> {
  return sendThrmlLayoutEmail({
    to: args.email,
    subject: "Your thrml account is open again",
    userId: args.userId,
    layout: {
      preview: "Your account is no longer closing",
      kicker: "Account",
      title: `Your account is open again, ${args.firstName ?? "there"}.`,
      paragraphs: [
        "It's no longer scheduled to be deleted, and everything is where you left it.",
        ...(args.listingsRestored > 0 ? ["Your listings are live again."] : []),
      ],
      cta: { label: "Go to thrml", href: THRML_APP_URL },
      footnote: "Questions? Just reply to this email.",
    },
  })
}
