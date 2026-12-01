import type { SupabaseClient } from "@supabase/supabase-js"

import { renderThrmlEmailPair } from "@/lib/emails/render-layout"
import { sendEmail } from "@/lib/emails/send"
import { THRML_APP_URL } from "@/lib/emails/transactional-send"
import { createAdminClient } from "@/lib/supabase/admin"

import { emailAlreadySent, logEmailSent } from "./email-log"
import { guestBookingsOpen } from "@/lib/host/host-funnel"
import { guestLaunchLabel } from "@/lib/launch-config"

const APP_URL = THRML_APP_URL
const EMAIL_TYPE = "biweekly_newsletter"

/** Monday anchor for fortnight counting (any past Monday works). */
const FORTNIGHT_EPOCH_UTC = Date.UTC(2026, 0, 5)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export type NewsletterEdition = {
  subject: string
  heroHeadline: string
  heroSubline: string
  paragraphs: string[]
  facts: string[]
}

/**
 * Rotating content bank. Editions cycle in order, one per fortnight,
 * so the sequence repeats roughly twice a year.
 */
export const NEWSLETTER_EDITIONS: NewsletterEdition[] = [
  {
    subject: "Why a weekly sauna sticks",
    heroHeadline: "Heat. Rest. Repeat.",
    heroSubline: "Making sauna a weekly ritual, not a once-a-year treat.",
    paragraphs: [
      "The people who love sauna most tend to go often. Once a week turns it from an outing into a ritual.",
    ],
    facts: [
      "Most sessions run 15 to 20 minutes in the heat, with a cool-down in between rounds.",
      "Two or three rounds is plenty. Listen to your body and leave when you're ready.",
      "Drink water before and after. You'll sweat more than you think.",
    ],
  },
  {
    subject: "Your first private sauna: what to expect",
    heroHeadline: "First time? Start here.",
    heroSubline: "A simple guide to your first session.",
    paragraphs: [
      "A private sauna is yours alone for your session, so there's no one to keep up with. Go at your own pace.",
    ],
    facts: [
      "Bring a towel to sit on, water and flip-flops. Many hosts provide towels, and the listing says which.",
      "Start low on the bench, where it's cooler, and move up if you want more heat.",
      "Step out to cool off between rounds. A cool shower or fresh air feels great.",
    ],
  },
  {
    subject: "An evening sauna, then sleep",
    heroHeadline: "Wind down warm.",
    heroSubline: "Why an evening session is a favorite.",
    paragraphs: [
      "Plenty of people book their sauna in the evening and say they sleep better after. The cool-down afterward is part of the ritual.",
    ],
    facts: [
      "Try finishing a session an hour or two before bed.",
      "End with a cool shower, then something calm.",
      "Evenings are popular, so book a little ahead.",
    ],
  },
  {
    subject: "Sauna is better together",
    heroHeadline: "Bring someone.",
    heroSubline: "Shared heat is a long tradition for a reason.",
    paragraphs: [
      "In Finland, the sauna is where conversations happen: no phones, no distractions, just heat and time.",
      "Many thrml saunas fit 2 to 4 people. One booking, split however you like.",
    ],
    facts: [
      "Finland has around 3 million saunas for 5.5 million people.",
      "Check the listing for how many guests the sauna fits before you invite the group.",
    ],
  },
  {
    subject: "Sauna after a workout",
    heroHeadline: "Train, then heat.",
    heroSubline: "Why a lot of people book the sauna after the gym.",
    paragraphs: [
      "A warm session after training is a favorite way to wind down. Go easy if you're already tired or dehydrated.",
    ],
    facts: [
      "Drink water first. A hard workout and a hot sauna both take it out of you.",
      "Keep the first round short and see how you feel.",
      "Feeling lightheaded? Step out, sit down and cool off.",
    ],
  },
  {
    subject: "The quietest room you'll find",
    heroHeadline: "The original off switch.",
    heroSubline: "Twenty minutes with nowhere else to be.",
    paragraphs: [
      "A sauna is one of the few places you can't bring a laptop. That's the point.",
    ],
    facts: [
      "Leave your phone outside. It doesn't like the heat anyway.",
      "Try slow breathing for the first few minutes.",
      "Even one session a week is a good start.",
    ],
  },
  {
    subject: "Sauna etiquette for private sessions",
    heroHeadline: "Good guests, great hosts.",
    heroSubline: "A few small habits that make every session better.",
    paragraphs: [
      "Booking someone's home sauna is a bit like staying at a friend's place. A little care goes a long way.",
    ],
    facts: [
      "Read the house rules and entry details before you arrive.",
      "Arrive on time and finish on time. The next guest may be right behind you.",
      "Sit on a towel, wipe up after yourself, and leave it as you found it.",
    ],
  },
  {
    subject: "Winter is sauna season",
    heroHeadline: "Lean into the cold.",
    heroSubline: "The colder it is outside, the better the heat feels.",
    paragraphs: [
      "Winter is peak sauna season. Stepping out into the cold between rounds is half the fun.",
    ],
    facts: [
      "Dress warm for the walk in and out. Bring a robe if you have one.",
      "Morning sessions are a great way to start a gray day.",
      "Weekend slots go first in winter, so book ahead.",
    ],
  },
]

/** Fortnight index since epoch — also selects the edition. */
export function fortnightIndex(now: Date = new Date()): number {
  const weeks = Math.floor((now.getTime() - FORTNIGHT_EPOCH_UTC) / WEEK_MS)
  return Math.floor(weeks / 2)
}

/** True on the Wednesday (Pacific) the biweekly newsletter goes out. */
export function isBiweeklyNewsletterDay(now: Date = new Date()): boolean {
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(now)
  return weekday === "Wed" && isBiweeklySendWeek(now)
}

/** True on "send weeks" (every other week relative to the epoch). */
export function isBiweeklySendWeek(now: Date = new Date()): boolean {
  const weeks = Math.floor((now.getTime() - FORTNIGHT_EPOCH_UTC) / WEEK_MS)
  return weeks >= 0 && weeks % 2 === 0
}

export function currentEdition(now: Date = new Date()): { tag: string; edition: NewsletterEdition } {
  const index = Math.max(0, fortnightIndex(now))
  return {
    tag: `edition_${index}`,
    edition: NEWSLETTER_EDITIONS[index % NEWSLETTER_EDITIONS.length],
  }
}

export async function buildBiweeklyNewsletterEmail(args: {
  edition: NewsletterEdition
  unsubscribeUrl: string
}): Promise<{ subject: string; html: string; text: string }> {
  const { edition } = args
  const { html, text } = await renderThrmlEmailPair({
    preview: edition.heroSubline,
    kicker: "The thrml Dispatch",
    title: edition.subject,
    hero: {
      headline: edition.heroHeadline,
      subline: edition.heroSubline,
    },
    paragraphs: edition.paragraphs,
    listItems: edition.facts,
    cta: guestBookingsOpen()
      ? { label: "Find a sauna", href: `${APP_URL}/explore` }
      : { label: `Look around before ${guestLaunchLabel()}`, href: `${APP_URL}/explore` },
    footnote: `You're getting the thrml Dispatch every two weeks. Unsubscribe: ${args.unsubscribeUrl}`,
    appUrl: APP_URL,
  })
  return { subject: edition.subject, html, text }
}

async function sendToNewsletterSubscribers(
  admin: SupabaseClient,
  tag: string,
  edition: NewsletterEdition
): Promise<{ sent: number; handled: Set<string> }> {
  const handled = new Set<string>()
  let sent = 0

  const { data: subscribers } = await admin
    .from("newsletter_subscribers")
    .select("email, last_biweekly_edition")
    .eq("is_active", true)

  for (const row of subscribers ?? []) {
    const email = (row.email as string | null)?.trim().toLowerCase()
    if (!email) continue
    handled.add(email)
    if (row.last_biweekly_edition === tag) continue

    const unsubscribeUrl = `${APP_URL}/unsubscribe?email=${encodeURIComponent(email)}`
    const { subject, html, text } = await buildBiweeklyNewsletterEmail({ edition, unsubscribeUrl })
    const result = await sendEmail({ to: email, subject, html, text })

    if (result.sent) {
      sent++
      await admin
        .from("newsletter_subscribers")
        .update({ last_biweekly_sent_at: new Date().toISOString(), last_biweekly_edition: tag })
        .eq("email", row.email as string)
    }
  }

  return { sent, handled }
}

async function sendToOptedInUsers(
  admin: SupabaseClient,
  tag: string,
  edition: NewsletterEdition,
  alreadyHandled: Set<string>
): Promise<{ sent: number }> {
  let sent = 0

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, notification_preferences")
    .eq("notification_preferences->>marketing_wellness_tips", "true")

  for (const profile of profiles ?? []) {
    const userId = profile.id as string
    if (await emailAlreadySent(userId, EMAIL_TYPE, tag)) continue

    const { data: authUser } = await admin.auth.admin.getUserById(userId)
    const email = authUser.user?.email?.trim().toLowerCase()
    if (!email || alreadyHandled.has(email)) continue

    const unsubscribeUrl = `${APP_URL}/dashboard/account#notifications`
    const { subject, html, text } = await buildBiweeklyNewsletterEmail({ edition, unsubscribeUrl })
    const result = await sendEmail({ to: email, subject, html, text, userId, preferenceKey: "marketing_wellness_tips" })

    if (result.sent) {
      await logEmailSent(userId, EMAIL_TYPE, tag)
      sent++
    }
  }

  return { sent }
}

/**
 * Weekly cron entry point; sends only on alternating ISO weeks.
 * Recipients: active newsletter subscribers + account holders opted into
 * wellness tips, deduped across both lists by email.
 */
export async function processBiweeklyNewsletter(now: Date = new Date()): Promise<{
  sent: number
  skipped_off_week: boolean
}> {
  if (!isBiweeklySendWeek(now)) return { sent: 0, skipped_off_week: true }

  const admin = createAdminClient()
  const { tag, edition } = currentEdition(now)

  const subscriberResult = await sendToNewsletterSubscribers(admin, tag, edition)
  const userResult = await sendToOptedInUsers(admin, tag, edition, subscriberResult.handled)

  return { sent: subscriberResult.sent + userResult.sent, skipped_off_week: false }
}
