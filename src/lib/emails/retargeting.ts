import { nudgedRecently } from "@/lib/emails/email-log"
import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"
import { guestBookingsOpen } from "@/lib/host/host-funnel"
import { guestLaunchLabel } from "@/lib/launch-config"
import { createAdminClient } from "@/lib/supabase/admin"

const APP_URL = THRML_APP_URL

type RetargetOptions = {
  skipEmails?: Set<string>
}

async function alreadySentEmail(userId: string, emailType: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data } = await admin
    .from("email_log")
    .select("id")
    .eq("user_id", userId)
    .eq("email_type", emailType)
    .maybeSingle()
  return Boolean(data)
}

async function logEmail(userId: string, emailType: string): Promise<void> {
  const admin = createAdminClient()
  await admin.from("email_log").upsert(
    { user_id: userId, email_type: emailType, reference_id: userId },
    { onConflict: "user_id,email_type,reference_id" }
  )
}

export async function processGuestRetargeting(options?: RetargetOptions): Promise<{ sent: number }> {
  const admin = createAdminClient()
  const now = new Date()
  const day3Start = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)
  const day3End = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)
  const day7Start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const day7End = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000)

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, created_at")
    .or("is_host.eq.false,is_host.is.null")
    // Host sign-ups who haven't listed yet get the host onboarding emails instead.
    .or("ui_intent.is.null,ui_intent.neq.host")
    .or(
      `and(created_at.gte.${day3Start.toISOString()},created_at.lte.${day3End.toISOString()}),` +
        `and(created_at.gte.${day7Start.toISOString()},created_at.lte.${day7End.toISOString()})`
    )

  if (!profiles?.length) return { sent: 0 }

  const guestIds = profiles.map((p) => p.id)
  const { data: existingBookings } = await admin
    .from("bookings")
    .select("guest_id")
    .in("guest_id", guestIds)
    .in("status", ["confirmed", "completed", "pending_host"])

  const guestIdsWithBookings = new Set((existingBookings ?? []).map((b) => b.guest_id as string))
  let sent = 0

  for (const profile of profiles) {
    if (guestIdsWithBookings.has(profile.id)) continue
    const createdAt = new Date(profile.created_at as string)
    const daysSince = Math.floor((now.getTime() - createdAt.getTime()) / (24 * 60 * 60 * 1000))
    const tag = daysSince <= 4 ? "guest_retarget_day3" : "guest_retarget_day7"

    if (await alreadySentEmail(profile.id, tag)) continue
    if (await nudgedRecently(profile.id)) continue

    const { data: authUser } = await admin.auth.admin.getUserById(profile.id)
    const email = authUser.user?.email
    if (!email) continue
    if (options?.skipEmails?.has(email.trim().toLowerCase())) continue

    const firstName = (profile.full_name as string | null)?.split(" ")[0] ?? "there"
    const exploreUrl = `${APP_URL}/explore`
    const open = guestBookingsOpen()
    const day3 = daysSince <= 4
    const subject = open
      ? day3
        ? "Private saunas near you"
        : "Still looking for a sauna?"
      : day3
        ? `A look at thrml before ${guestLaunchLabel()}`
        : `${guestLaunchLabel()} is coming up`

    const result = await sendThrmlLayoutEmail({
      to: email,
      subject,
      userId: profile.id,
      preferenceKey: "marketing_offers",
      layout: {
        preview: subject,
        kicker: "For you",
        title: `Hi ${firstName}.`,
        paragraphs: open
          ? day3
            ? [
                "Private saunas, hosted by people in your neighborhood: wood-fired, barrel and cabin-style, booked by the session.",
                "The whole sauna is yours for your time. No membership.",
              ]
            : [
                "There are private saunas open this week, a short drive from you.",
                "Pick a time, bring a friend or two, and have it to yourselves.",
              ]
          : day3
            ? [
                `thrml opens for bookings on ${guestLaunchLabel()}. Private saunas, hosted by people around Seattle, booked by the session.`,
                "Have a look now, and tap the heart on any you like so they're easy to find on launch day.",
              ]
            : [
                `Bookings open ${guestLaunchLabel()}. Your account is ready, so booking will take a minute.`,
                "In the meantime, you can browse the saunas and save your favorites.",
              ],
        cta: {
          label: open ? (day3 ? "Find a sauna" : "See what's open") : "Look around",
          href: exploreUrl,
        },
        footnote: `Unsubscribe: ${APP_URL}/dashboard/account#notifications`,
      },
    })

    if (result.sent) {
      await logEmail(profile.id, tag)
      sent++
    }
  }

  return { sent }
}
