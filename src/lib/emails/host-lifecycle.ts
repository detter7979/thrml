import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"
import {
  draftProgressPercent,
  guestBookingsOpen,
  hostProgressUpdatePeriod,
  hostSetupSteps,
  hostSpaceTypesSentence,
  pickDraftReminder,
  pickIdentityStartReminder,
  pickNoListingNudge,
  type DraftReminderTag,
  type IdentityStartReminderTag,
  type NoListingNudgeTag,
} from "@/lib/host/host-funnel"
import { fetchFoundingHostSettings, foundingSpotsRemaining } from "@/lib/host/founding-host"
import { loadLaunchReadiness } from "@/lib/launch/load-readiness"
import { LAUNCH_CRITERIA } from "@/lib/launch/readiness"
import { guestLaunchLabel, isSaunasOnlyLaunch } from "@/lib/launch-config"
import { createAdminClient } from "@/lib/supabase/admin"

import { emailAlreadySent, logEmailSent, nudgedRecently } from "./email-log"

const APP_URL = THRML_APP_URL

const EMAIL_POLICIES = "host_policies"
const EMAIL_LISTING_BEST_PRACTICES = "host_listing_best_practices"
const EMAIL_FIRST_LISTING_LIVE = "host_first_listing_live"
const EMAIL_STRIPE_REMINDER_1 = "host_stripe_connect_reminder_1"
const EMAIL_STRIPE_REMINDER_2 = "host_stripe_connect_reminder_2"
const EMAIL_TIPS_CLEANLINESS = "host_tips_cleanliness"
const EMAIL_TIPS_SCHEDULING = "host_tips_scheduling"

const DAY_MS = 24 * 60 * 60 * 1000

type HostProfileRow = {
  id: string
  full_name: string | null
  created_at: string
  stripe_account_id?: string | null
  stripe_payouts_enabled?: boolean | null
  id_verified?: boolean | null
  id_verification_status?: string | null
  founding_host?: boolean | null
}

type DraftRow = {
  host_id: string
  step: number
  total_steps: number
  photo_urls: string[] | null
  updated_at: string
}

function firstName(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim()
  return trimmed ? (trimmed.split(/\s+/)[0] ?? "there") : "there"
}

function daysSince(iso: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS)
}

async function emailForProfile(profileId: string): Promise<string | null> {
  const admin = createAdminClient()
  const { data } = await admin.auth.admin.getUserById(profileId)
  return data.user?.email ?? null
}

/** Day 1 — host standards & policies (transactional onboarding). */
async function sendHostPoliciesEmail(profile: HostProfileRow): Promise<boolean> {
  if (await emailAlreadySent(profile.id, EMAIL_POLICIES)) return false
  const email = await emailForProfile(profile.id)
  if (!email) return false

  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: profile.id,
    preferenceKey: "new_booking",
    subject: "Hosting on thrml: what guests can count on",
    layout: {
      preview: "Four things every thrml host does",
      kicker: "Host standards",
      title: "What makes a great session.",
      greeting: `Hi ${firstName(profile.full_name)},`,
      paragraphs: [
        "Before your first guest arrives, here's what every thrml host does:",
      ],
      listItems: [
        "Clean between sessions: wipe the benches and handles, air it out, and put out fresh towels if you offer them.",
        "Keep the listing accurate. Photos, entry details and amenities should match what guests find.",
        "Honor confirmed bookings, and keep your calendar current so you don't have to cancel.",
        "Put safety first: post usage guidance, keep the heater maintained and keep your insurance current.",
      ],
      cta: { label: "Review host policies", href: `${APP_URL}/legal` },
      footnote:
        "Cancellations, refunds and payout timing are in your host dashboard. Questions? Just reply to this email.",
    },
  })

  if (result.sent) await logEmailSent(profile.id, EMAIL_POLICIES)
  return result.sent
}

/** Day 2 — best practices for creating a listing that books. */
async function sendListingBestPracticesEmail(profile: HostProfileRow): Promise<boolean> {
  if (await emailAlreadySent(profile.id, EMAIL_LISTING_BEST_PRACTICES)) return false
  const email = await emailForProfile(profile.id)
  if (!email) return false

  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: profile.id,
    preferenceKey: "new_booking",
    subject: "Five things that help a sauna listing book",
    layout: {
      preview: "Photos, price, entry details and open times",
      kicker: "Listing tips",
      title: "A listing guests want to book.",
      greeting: `Hi ${firstName(profile.full_name)},`,
      paragraphs: ["Five things that help:"],
      listItems: [
        "Lead with your best photo: bright, with the sauna warm and lit. More photos give guests a better feel for it.",
        "Price to get your first reviews. Start a little under similar saunas nearby, then raise it as reviews come in.",
        "Write entry details the way you'd tell a friend: parking, how to get in, what to bring, where the lights are.",
        "Open the times people want. Evenings and weekend mornings are popular for a sauna.",
        "Leave a buffer between sessions so you have time to reset the sauna.",
      ],
      cta: { label: "View my listings", href: `${APP_URL}/dashboard/listings` },
    },
  })

  if (result.sent) await logEmailSent(profile.id, EMAIL_LISTING_BEST_PRACTICES)
  return result.sent
}

/** Sent once when a host's first listing goes live. */
async function sendFirstListingLiveEmail(args: {
  profile: HostProfileRow
  listingId: string
  listingTitle: string | null
}): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, EMAIL_FIRST_LISTING_LIVE)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  const title = args.listingTitle ?? "Your sauna"
  const open = guestBookingsOpen()
  const founding = args.profile.founding_host === true ? await fetchFoundingHostSettings(createAdminClient()) : null
  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "new_booking",
    subject: open ? `Getting your first booking for ${title}` : `Getting ${title} ready for launch day`,
    layout: {
      preview: open ? "A few things that help a new listing" : `Guest bookings open ${guestLaunchLabel()}`,
      art: "intro",
      kicker: open ? "Your first booking" : "Launch day",
      title: open ? "Now, your first booking." : "Ready for day one.",
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: open
        ? [
            `${title} is live and guests nearby can book it.`,
            "Three things that help a new listing:",
          ]
        : [
            founding
              ? `${title} is approved, and as a founding host your fee is ${founding.feePercent}% for your first ${founding.windowDays} days of bookings. The clock starts at your first booking.`
              : `${title} is approved.`,
            `Guest bookings open ${guestLaunchLabel()}. To be ready on day one:`,
          ],
      listItems: open
        ? [
            "Share your listing link with friends and neighbors.",
            "Keep the next two weekends open. That's when many people look for a sauna.",
            "Make sure payouts are connected. Guests can't book until they are.",
          ]
        : [
            "Connect payouts. Guests can't book your sauna until they're set up.",
            "Keep your calendar open a few weeks out so your sauna is bookable on launch day.",
            "Know someone with a home sauna? Send them our way. More saunas means a stronger launch.",
          ],
      cta: { label: "View my listing", href: `${APP_URL}/listings/${args.listingId}` },
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, EMAIL_FIRST_LISTING_LIVE)
  return result.sent
}

/** Stripe payout reminder for hosts with a live listing but payouts not enabled. */
async function sendStripeConnectReminder(args: {
  profile: HostProfileRow
  reminderTag: typeof EMAIL_STRIPE_REMINDER_1 | typeof EMAIL_STRIPE_REMINDER_2
}): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, args.reminderTag)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  const second = args.reminderTag === EMAIL_STRIPE_REMINDER_2
  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "payout_sent",
    subject: second
      ? "Guests can't book your sauna yet"
      : "One step left: connect payouts",
    layout: {
      preview: "Guests can book once payouts are connected",
      kicker: "Payouts",
      title: second ? "Your listing is approved. Payouts aren't set up." : "Connect payouts to open bookings.",
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: second
        ? [
            "Guests see your sauna, but they can't book it until payouts are connected, because we'd have nowhere to send your earnings.",
            "It takes about 3 minutes through Stripe: your name, date of birth, address, the last 4 of your SSN and your bank. You don't need a business.",
          ]
        : [
            "Your listing is approved. The last step is connecting payouts through Stripe, our payments partner.",
            "Guests can book your sauna as soon as it's done, and your earnings reach your bank about a day after each session.",
          ],
      cta: { label: "Connect payouts", href: `${APP_URL}/dashboard/account#payout-settings` },
      footnote: "thrml never sees or stores your bank details. Stripe handles them.",
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, args.reminderTag)
  return result.sent
}

const NO_LISTING_COPY: Record<
  NoListingNudgeTag,
  { subject: string; preview: string; title: string; paragraphs: string[]; cta: string }
> = {
  host_no_listing_nudge_1: {
    subject: "Your sauna is about 10 minutes from listed",
    preview: "Photos, a price and your hours. That's it.",
    title: "Let's get your sauna listed.",
    paragraphs: [
      "You signed up to host on thrml but haven't listed your sauna yet. It takes about 10 minutes: a few photos, a price per session and the hours you're open.",
      `${hostSpaceTypesSentence(isSaunasOnlyLaunch())} One space is plenty to start.`,
    ],
    cta: "List my space",
  },
  host_no_listing_nudge_2: {
    subject: "Want a hand setting up your listing?",
    preview: "Reply and we'll walk through it with you",
    title: "We're happy to help you list.",
    paragraphs: [
      "Not sure what to charge, what to photograph or how guests get in? Reply to this email and we'll answer, or we can set up a 15-minute call and list it together.",
      "We're starting with a small group of hosts in Seattle, and we'd love your sauna to be one of them.",
    ],
    cta: "Finish my listing",
  },
  host_no_listing_nudge_3: {
    subject: "Still thinking about hosting?",
    preview: "Your account is ready whenever you are",
    title: "Your host account is ready when you are.",
    paragraphs: [
      "This is our last reminder about listing your sauna. Listing is free, you set your price and hours, and you can pause any time.",
      "If hosting isn't for you right now, no problem. We won't keep asking. If something stopped you, a quick reply really helps us.",
    ],
    cta: "List my space",
  },
}

async function sentTagsWithPrefix(profileId: string, prefix: string): Promise<Set<string>> {
  const admin = createAdminClient()
  const { data } = await admin
    .from("email_log")
    .select("email_type")
    .eq("user_id", profileId)
    .like("email_type", `${prefix}%`)
  return new Set((data ?? []).map((row) => String(row.email_type)))
}

/** Draft started but not published — day 1 and 4 after the host last touched it. */
async function sendDraftReminder(args: {
  profile: HostProfileRow
  draft: DraftRow
  tag: DraftReminderTag
}): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, args.tag)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  // The saunas-only wizard skips the service-type step, so it starts at step 2.
  const firstStep = isSaunasOnlyLaunch() ? 2 : 1
  const percent = draftProgressPercent(args.draft.step, args.draft.total_steps, firstStep)
  const photoCount = (args.draft.photo_urls ?? []).length
  const second = args.tag === "host_draft_reminder_2"

  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "new_booking",
    subject: second ? "Your listing draft is still saved" : `Your listing is ${percent}% done`,
    layout: {
      preview: "Everything you entered is saved",
      kicker: "Finish your listing",
      title: second ? "Your draft is right where you left it." : `You're ${percent}% of the way there.`,
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: [
        photoCount > 0
          ? `Your details and ${photoCount} photo${photoCount === 1 ? "" : "s"} are saved. Finish the last steps and we'll review it.`
          : "Everything you entered is saved. Finish the last steps and we'll review it.",
        second
          ? "Stuck on pricing, photos or access details? Reply to this email and we'll help you finish it."
          : "It usually takes a few more minutes.",
      ],
      cta: { label: "Finish my listing", href: `${APP_URL}/dashboard/host/new` },
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, args.tag)
  return result.sent
}

/** Live listing, identity verification never started — day 2 and 7 after the listing. */
async function sendIdentityStartReminder(args: {
  profile: HostProfileRow
  tag: IdentityStartReminderTag
}): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, args.tag)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  const second = args.tag === "host_identity_start_reminder_2"
  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "new_booking",
    subject: second ? "Guests look for the Verified Host badge" : "Get your Verified Host badge",
    layout: {
      preview: "A quick ID check through Stripe, about 2 minutes",
      kicker: "Verify your identity",
      title: "Show guests they're booking with a real person.",
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: [
        "Guests are booking time at your home, so trust matters. Verifying your identity adds the Verified Host badge to your profile and listing.",
        "It's a quick ID check through Stripe and takes about 2 minutes. thrml never sees or stores your ID.",
      ],
      cta: { label: "Verify my identity", href: `${APP_URL}/dashboard/account#identity` },
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, args.tag)
  return result.sent
}

/** Hosts who signed up but haven't published a listing — day 3, 7 and 14. */
async function sendNoListingNudge(args: { profile: HostProfileRow; tag: NoListingNudgeTag }): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, args.tag)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  const copy = NO_LISTING_COPY[args.tag]
  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "new_booking",
    subject: copy.subject,
    layout: {
      preview: copy.preview,
      kicker: "Finish setting up",
      title: copy.title,
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: copy.paragraphs,
      cta: { label: copy.cta, href: `${APP_URL}/become-a-host?resume=1` },
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, args.tag)
  return result.sent
}

/** Rotating host tips (marketing-gated). */
async function sendHostTipsEmail(args: {
  profile: HostProfileRow
  tag: typeof EMAIL_TIPS_CLEANLINESS | typeof EMAIL_TIPS_SCHEDULING
}): Promise<boolean> {
  if (await emailAlreadySent(args.profile.id, args.tag)) return false
  const email = await emailForProfile(args.profile.id)
  if (!email) return false

  const cleanliness = args.tag === EMAIL_TIPS_CLEANLINESS
  const result = await sendThrmlLayoutEmail({
    to: email,
    userId: args.profile.id,
    preferenceKey: "marketing_product_updates",
    subject: cleanliness
      ? "Host tips: the 15-minute reset that earns 5-star reviews"
      : "Host tips: schedule like the top hosts do",
    layout: {
      preview: cleanliness
        ? "A simple turnover routine guests notice immediately"
        : "Availability patterns that fill your calendar",
      kicker: "Host tips",
      title: cleanliness ? "Cleanliness is your best review magnet." : "Your calendar is a growth lever.",
      greeting: `Hi ${firstName(args.profile.full_name)},`,
      paragraphs: cleanliness
        ? ["Guests mention cleanliness in reviews more than any other factor. A repeatable reset routine:"]
        : ["A few scheduling habits separate consistently-booked hosts from everyone else:"],
      listItems: cleanliness
        ? [
            "Wipe benches, handles, and controls with a sauna-safe cleaner after every session.",
            "Restock towels and set them out the same way every time. Guests notice the care.",
            "Check the heater and thermometer before each guest window so the sauna is up to temperature on arrival.",
            "Do a quick smell check. The sauna should smell like cedar, or nothing at all.",
            "Photograph your 'reset state' once and match it before every booking.",
          ]
        : [
            "Open evenings, roughly 6 to 10 PM, and weekend mornings. Those are popular sauna times.",
            "Leave a buffer between sessions so you never rush a reset.",
            "Block your personal time ahead, so you don't have to decline requests.",
            "Turn on instant book once your routine feels easy. Guests can book without waiting on you.",
          ],
      cta: { label: "View my listings", href: `${APP_URL}/dashboard/listings` },
      footnote: `You're receiving host tips because product updates are enabled. Manage preferences: ${APP_URL}/dashboard/account#notifications`,
    },
  })

  if (result.sent) await logEmailSent(args.profile.id, args.tag)
  return result.sent
}

/**
 * Daily cron: walks new-ish hosts through policies → listing playbook →
 * first-listing celebration → Stripe payouts → ongoing tips.
 * Every send is deduped via email_log, so windows are intentionally wide.
 */
export async function processHostLifecycle(): Promise<{ sent: number }> {
  const admin = createAdminClient()
  const now = new Date()
  const lookback = new Date(now.getTime() - 30 * DAY_MS).toISOString()
  let sent = 0

  const { data: hostsRaw } = await admin
    .from("profiles")
    .select(
      "id, full_name, created_at, stripe_account_id, stripe_payouts_enabled, id_verified, id_verification_status, founding_host"
    )
    // Include hosts who signed up with host intent but haven't published yet — `is_host` is only
    // set once a listing is created, and those are exactly the hosts who need reminders.
    .or("is_host.eq.true,ui_intent.in.(host,both)")
    .gte("created_at", lookback)

  const hosts = (hostsRaw ?? []) as HostProfileRow[]
  if (!hosts.length) return { sent: 0 }

  const hostIds = hosts.map((h) => h.id)
  const { data: listingsRaw } = await admin
    .from("listings")
    .select("id, host_id, title, created_at, is_active")
    .in("host_id", hostIds)
    .order("created_at", { ascending: true })

  const { data: draftsRaw } = await admin
    .from("host_listing_drafts")
    .select("host_id, step, total_steps, photo_urls, updated_at")
    .in("host_id", hostIds)
  const draftByHost = new Map<string, DraftRow>(
    ((draftsRaw ?? []) as DraftRow[]).map((draft) => [draft.host_id, draft])
  )

  const firstListingByHost = new Map<string, { id: string; title: string | null; created_at: string; is_active: boolean }>()
  for (const row of listingsRaw ?? []) {
    const hostId = row.host_id as string
    if (!firstListingByHost.has(hostId)) {
      firstListingByHost.set(hostId, {
        id: row.id as string,
        title: (row.title as string | null) ?? null,
        created_at: row.created_at as string,
        is_active: Boolean(row.is_active),
      })
    }
  }

  for (const host of hosts) {
    // One automated email per person per day across all jobs (see nudgedRecently).
    if (await nudgedRecently(host.id)) continue
    const age = daysSince(host.created_at, now)
    const listing = firstListingByHost.get(host.id)
    const payoutsReady = Boolean(host.stripe_payouts_enabled)

    // At most one lifecycle email per host per run — a backlog drips out
    // one message per day instead of arriving as a stack.
    try {
      if (age >= 1 && (await sendHostPoliciesEmail(host))) {
        sent++
        continue
      }
      if (age >= 2 && (await sendListingBestPracticesEmail(host))) {
        sent++
        continue
      }

      if (!listing) {
        const draft = draftByHost.get(host.id)
        if (draft) {
          // Started a draft: remind them to finish it instead of the generic "list your space".
          const reminder = pickDraftReminder(
            daysSince(draft.updated_at, now),
            await sentTagsWithPrefix(host.id, "host_draft_reminder_")
          )
          if (reminder && (await sendDraftReminder({ profile: host, draft, tag: reminder }))) {
            sent++
            continue
          }
        } else {
          const nudge = pickNoListingNudge(age, await sentTagsWithPrefix(host.id, "host_no_listing_nudge_"))
          if (nudge && (await sendNoListingNudge({ profile: host, tag: nudge }))) {
            sent++
            continue
          }
        }
      }

      if (listing?.is_active) {
        if (await sendFirstListingLiveEmail({ profile: host, listingId: listing.id, listingTitle: listing.title })) {
          sent++
          continue
        }

        const listingAge = daysSince(listing.created_at, now)
        if (!payoutsReady) {
          const stripeTag =
            listingAge >= 9 ? EMAIL_STRIPE_REMINDER_2 : listingAge >= 2 ? EMAIL_STRIPE_REMINDER_1 : null
          if (stripeTag && (await sendStripeConnectReminder({ profile: host, reminderTag: stripeTag }))) {
            sent++
            continue
          }
        }

        const verificationNeverStarted =
          !host.id_verified && (host.id_verification_status == null || host.id_verification_status === "")
        if (verificationNeverStarted) {
          const identityTag = pickIdentityStartReminder(
            listingAge,
            await sentTagsWithPrefix(host.id, "host_identity_start_reminder_")
          )
          if (identityTag && (await sendIdentityStartReminder({ profile: host, tag: identityTag }))) {
            sent++
            continue
          }
        }

        if (age >= 10 && (await sendHostTipsEmail({ profile: host, tag: EMAIL_TIPS_CLEANLINESS }))) {
          sent++
          continue
        }
        if (age >= 21 && (await sendHostTipsEmail({ profile: host, tag: EMAIL_TIPS_SCHEDULING }))) {
          sent++
          continue
        }
      }
    } catch (error) {
      console.error("[emails/host-lifecycle] failed for host", {
        hostId: host.id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return { sent }
}


/**
 * Pre-launch progress update to every host every 14 days: how many spaces are live, the
 * host's own setup status, and a referral ask. Stops once guest bookings open.
 */
export async function processHostProgressUpdates(now = new Date()): Promise<{ sent: number; period: string | null }> {
  if (guestBookingsOpen()) return { sent: 0, period: null }
  const period = hostProgressUpdatePeriod(now)
  if (!period) return { sent: 0, period: null }

  const admin = createAdminClient()
  const [report, foundingSettings] = await Promise.all([
    loadLaunchReadiness(admin, now),
    fetchFoundingHostSettings(admin),
  ])
  const spotsLeft = await foundingSpotsRemaining(admin, foundingSettings.cap)

  const { data: hostRows } = await admin
    .from("profiles")
    .select("id, full_name, host_terms_accepted, id_verified, stripe_payouts_enabled")
    .or("is_host.eq.true,ui_intent.in.(host,both)")
  const hosts = (hostRows ?? []) as {
    id: string
    full_name: string | null
    host_terms_accepted: boolean | null
    id_verified: boolean | null
    stripe_payouts_enabled: boolean | null
  }[]
  if (!hosts.length) return { sent: 0, period }

  const hostIds = hosts.map((host) => host.id)
  const [{ data: liveRows }, { data: draftRows }] = await Promise.all([
    admin.from("listings").select("host_id").eq("is_active", true).in("host_id", hostIds),
    admin.from("host_listing_drafts").select("host_id, step, total_steps").in("host_id", hostIds),
  ])
  const liveHosts = new Set((liveRows ?? []).map((row) => String(row.host_id)))
  const drafts = new Map((draftRows ?? []).map((row) => [String(row.host_id), row]))
  const firstStep = isSaunasOnlyLaunch() ? 2 : 1

  const tag = `host_progress_update_${period}`
  const target = LAUNCH_CRITERIA.hostFacingTarget
  const live = Math.min(report.liveCount, target)
  let sent = 0

  for (const host of hosts) {
    if (await emailAlreadySent(host.id, tag)) continue
    const email = await emailForProfile(host.id)
    if (!email) continue

    const draft = drafts.get(host.id)
    const { steps, completed, total } = hostSetupSteps({
      hostTermsAccepted: host.host_terms_accepted === true,
      hasLiveListing: liveHosts.has(host.id),
      draftPercent: draft ? draftProgressPercent(Number(draft.step), Number(draft.total_steps ?? 5), firstStep) : null,
      idVerified: host.id_verified === true,
      payoutsEnabled: host.stripe_payouts_enabled === true,
    })
    const next = steps.find((step) => !step.done)

    const result = await sendThrmlLayoutEmail({
      to: email,
      userId: host.id,
      preferenceKey: "new_booking",
      subject: `thrml update: ${live} of ${target} spaces live`,
      layout: {
        preview: "Where founding host onboarding stands, and what's next",
        kicker: "Founding host update",
        title: `${live} of ${target} spaces are live.`,
        greeting: `Hi ${firstName(host.full_name)},`,
        paragraphs: [
          `Here's where things stand: ${report.liveCount} space${report.liveCount === 1 ? " is" : "s are"} live across ${report.areaCount} area${report.areaCount === 1 ? "" : "s"} of Seattle. Guest bookings open ${guestLaunchLabel()}.`,
          completed === total
            ? "Your setup is complete, so you're ready for day one. Thank you!"
            : `Your setup: ${completed} of ${total} steps done.${next ? ` Next up: ${next.label.toLowerCase()}.` : ""}`,
          spotsLeft > 0
            ? `Know someone with a home sauna? Send them to usethrml.com/become-a-host. ${spotsLeft} founding host spot${spotsLeft === 1 ? " is" : "s are"} left, with a ${foundingSettings.feePercent}% host fee for their first ${foundingSettings.windowDays} days of bookings.`
            : "Know someone with a home sauna? Send them to usethrml.com/become-a-host. More saunas means a stronger launch.",
        ],
        cta: next
          ? { label: next.cta === "Start" ? "List my space" : `${next.cta} now`, href: `${APP_URL}${next.href}` }
          : { label: "View my dashboard", href: `${APP_URL}/dashboard` },
        footnote: "Questions or feedback? Just reply. It goes straight to Dom and Casie.",
      },
    })

    if (result.sent) {
      await logEmailSent(host.id, tag)
      sent++
    }
  }

  return { sent, period }
}
