import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"
import { guestBookingsOpen, hostSpaceTypesSentence } from "@/lib/host/host-funnel"
import { guestLaunchLabel, isSaunasOnlyLaunch } from "@/lib/launch-config"
import { createAdminClient } from "@/lib/supabase/admin"

const APP_URL = THRML_APP_URL

export async function sendHostWelcomeEmail(args: {
  userId: string | null
  email: string
  firstName: string | null
}): Promise<{ sent: boolean; error?: string }> {
  const name = args.firstName ?? "there"
  const listingUrl = `${APP_URL}/become-a-host?resume=1`
  const payoutsUrl = `${APP_URL}/dashboard/account#payout-settings`
  const open = guestBookingsOpen()

  return sendThrmlLayoutEmail({
    to: args.email,
    subject: "Welcome to thrml. Let's get your sauna listed.",
    userId: args.userId,
    preferenceKey: "new_booking",
    layout: {
      preview: "Three steps to your first booking",
      art: "choose",
      kicker: "Welcome",
      title: `Welcome to thrml, ${name}.`,
      paragraphs: [
        open
          ? "You're set up as a host. Three steps to your first booking:"
          : `You're one of our first hosts in Seattle. Guest bookings open ${guestLaunchLabel()}, and three steps get you ready:`,
      ],
      listItems: [
        `List your sauna: a few photos (3 or more), your price per session and your hours. ${hostSpaceTypesSentence(isSaunasOnlyLaunch())}`,
        "Verify your ID through Stripe. It takes about two minutes, and your listing goes live once you're verified.",
        "Connect payouts so your earnings go straight to your bank, about a day after each session.",
      ],
      cta: { label: "List my sauna", href: listingUrl },
      footnote: `Already listed? Connect payouts from your account: ${payoutsUrl}. Questions? Just reply to this email.`,
    },
  })
}

export async function sendGuestWelcomeEmail(args: {
  userId: string | null
  email: string
  firstName: string | null
}): Promise<{ sent: boolean; error?: string }> {
  const name = args.firstName ?? "there"
  const exploreUrl = `${APP_URL}/explore`

  const open = guestBookingsOpen()
  const launch = guestLaunchLabel()

  return sendThrmlLayoutEmail({
    to: args.email,
    subject: open ? "Welcome to thrml. Your sauna is waiting." : `Welcome to thrml. Bookings open ${launch}.`,
    userId: args.userId,
    preferenceKey: "new_booking",
    layout: {
      preview: "Private saunas near you, booked by the session",
      art: "intro",
      kicker: "Welcome",
      title: `Welcome to thrml, ${name}.`,
      paragraphs: open
        ? ["Private saunas near you, booked by the session. The whole sauna is yours for your time.", "How it works:"]
        : [
            `Private saunas near you, booked by the session. The whole sauna is yours for your time. Bookings open ${launch}.`,
            "How it works:",
          ],
      listItems: [
        "Find a sauna by neighborhood, price and open times.",
        "Book it, or send a request if the host confirms each booking.",
        "Read the house rules. Every listing explains how to get in and what to bring.",
        "Show up and unwind. Your entry details arrive by email before your session.",
      ],
      cta: { label: open ? "Find a sauna near you" : "Look around", href: exploreUrl },
      footnote: open ? undefined : "Tap the heart on any sauna you like, so it's easy to find on launch day.",
    },
  })
}

/**
 * Atomically claims the one welcome email per account. Signup can reach three places at once
 * (the auth callback, the signup page's "registered" event and the host flow's "started" event);
 * only the caller that flips onboarding_email_sent from false to true sends.
 */
async function claimOnboardingEmail(userId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("profiles")
    .update({ onboarding_email_sent: true })
    .eq("id", userId)
    .eq("onboarding_email_sent", false)
    .select("id")
  if (error) {
    console.error("[onboarding] claim failed", { userId, message: error.message })
    return false
  }
  return (data?.length ?? 0) > 0
}

async function releaseOnboardingEmail(userId: string) {
  const admin = createAdminClient()
  await admin.from("profiles").update({ onboarding_email_sent: false }).eq("id", userId)
}

/** True if this person is signing up to host: host intent, or a host application on file. */
async function isHostProspect(userId: string, email: string): Promise<boolean> {
  const admin = createAdminClient()
  const [{ data: profile }, { data: application }] = await Promise.all([
    admin.from("profiles").select("ui_intent").eq("id", userId).maybeSingle(),
    admin
      .from("host_applications")
      .select("id")
      .or(`user_id.eq.${userId},email.eq.${email.toLowerCase()}`)
      .limit(1)
      .maybeSingle(),
  ])
  return profile?.ui_intent === "host" || profile?.ui_intent === "both" || Boolean(application)
}

/**
 * Sends exactly one welcome email per account: the host welcome for host prospects, the guest
 * welcome for everyone else. Safe to call from every signup path.
 */
export async function sendWelcomeEmailOnce(args: {
  userId: string
  email: string
  firstName: string | null
  /** The caller already knows this is a host signup (host funnel page or host flow). */
  host?: boolean
}): Promise<{ sent: boolean; skipped?: boolean }> {
  if (!(await claimOnboardingEmail(args.userId))) return { sent: false, skipped: true }

  const host = args.host === true || (await isHostProspect(args.userId, args.email))
  const send = host ? sendHostWelcomeEmail : sendGuestWelcomeEmail
  const result = await send({ userId: args.userId, email: args.email, firstName: args.firstName }).catch(
    (err: unknown) => ({ sent: false, error: err instanceof Error ? err.message : String(err) })
  )
  if (!result.sent) await releaseOnboardingEmail(args.userId)
  return { sent: result.sent }
}

/** @deprecated use sendWelcomeEmailOnce, which claims before sending. */
export async function markOnboardingEmailSent(userId: string): Promise<void> {
  const admin = createAdminClient()
  await admin
    .from("profiles")
    .update({ onboarding_email_sent: true })
    .eq("id", userId)
    .eq("onboarding_email_sent", false)
}
