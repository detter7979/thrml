import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"

import { isAccessDetailsDue } from "@/lib/access/access-timing"
import { sendAccessCode } from "@/lib/access/send-access-code"
import { nextRemindersRunAt, sessionInstant } from "@/lib/session-time"
import {
  sendAutomatedBookingConfirmedMessage,
  sendAutomatedBookingRequestSentMessage,
} from "@/lib/automated-messages"
import {
  sendGuestBookingRequestReceivedEmail,
  sendGuestBookingConfirmedEmail,
  sendHostBookingRequestEmail,
  sendHostBookingConfirmedEmail,
} from "@/lib/emails"
import { sendPostSessionEmails } from "@/lib/emails/post-session"
import { sendGA4Event } from "@/lib/analytics/measurement-protocol"
import { fireServerEvent } from "@/lib/agent/meta-capi"
import { mergeBookingLegalException, resolveActiveWaiverVersionForServiceType } from "@/lib/waiver-templates"
import { normalizeNotificationPreferences } from "@/lib/notification-preferences"
import { recordBookingCapture } from "@/lib/finance/booking-refund"
import {
  handleStripeDisputeEvent,
  handleStripeRefundEvent,
} from "@/lib/finance/stripe-webhook-handlers"
import { processReferralConversion } from "@/lib/referral"
import { stripe } from "@/lib/stripe"
import { markIdentityVerified } from "@/lib/host/identity"
import { createAdminClient } from "@/lib/supabase/admin"

function isCodeAccessType(value: unknown) {
  return (
    typeof value === "string" &&
    ["code", "lockbox", "smart_lock"].includes(value.trim().toLowerCase())
  )
}

export async function POST(req: NextRequest) {
  console.log("[stripe/webhook] Incoming webhook request")
  const body = await req.text()
  const sig = req.headers.get("stripe-signature")

  if (!sig) {
    console.log("[stripe/webhook] Missing stripe signature header")
    return NextResponse.json({ error: "Missing stripe signature." }, { status: 400 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch {
    console.error("[stripe/webhook] Invalid signature during constructEvent")
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  console.log("[stripe/webhook] Event received", {
    type: event.type,
    id: event.id,
  })
  const supportedEvents = new Set([
    "checkout.session.completed",
    "payment_intent.succeeded",
    "payment_intent.amount_capturable_updated",
    "payment_intent.payment_failed",
    "payment_intent.canceled",
    "refund.created",
    "refund.updated",
    "charge.dispute.created",
    "charge.dispute.updated",
    "charge.dispute.closed",
    "charge.dispute.funds_withdrawn",
    "account.updated",
    "identity.verification_session.verified",
    "identity.verification_session.requires_input",
    "identity.verification_session.canceled",
  ])
  if (!supportedEvents.has(event.type)) {
    console.log("[stripe/webhook] Ignoring unsupported event type", {
      type: event.type,
      id: event.id,
    })
    return NextResponse.json({ received: true })
  }

  const supabase = createAdminClient()

  if (event.type === "refund.created" || event.type === "refund.updated") {
    const refund = event.data.object as Stripe.Refund
    if (refund.status === "succeeded") {
      await handleStripeRefundEvent(supabase, event, refund)
    }
  }

  if (
    event.type === "charge.dispute.created" ||
    event.type === "charge.dispute.updated" ||
    event.type === "charge.dispute.closed" ||
    event.type === "charge.dispute.funds_withdrawn"
  ) {
    await handleStripeDisputeEvent(supabase, event, event.data.object as Stripe.Dispute)
  }

  if (event.type === "payment_intent.succeeded") {
    const pi = event.data.object as Stripe.PaymentIntent
    const bookingId = pi.metadata.booking_id ?? pi.metadata.bookingId
    const newsletterOptIn =
      pi.metadata.newsletterOptIn === "true" || pi.metadata.newsletter_opt_in === "true"

    console.log("[stripe/webhook] payment_intent.succeeded", {
      paymentIntentId: pi.id,
      paymentIntentStatus: pi.status,
      bookingId,
      metadata: pi.metadata,
    })

    if (bookingId) {
      const { data: booking } = await supabase
        .from("bookings")
        .select(
          "id, status, access_code, listing_id, guest_id, host_id, session_date, start_time, end_time, duration_hours, guest_count, total_charged, host_payout, automated_messages_sent, waiver_version, waiver_accepted, metadata, referral_credit_applied_cents, user_credit_applied_cents"
        )
        .eq("id", bookingId)
        .maybeSingle()

      console.log("[stripe/webhook] Booking lookup result", {
        bookingFound: Boolean(booking?.id),
        bookingId,
      })

      let waiverVerified = false
      let waiverException: Record<string, unknown> | null = null

      if (booking?.listing_id) {
        const { data: listingWaiverRow } = await supabase
          .from("listings")
          .select("service_type")
          .eq("id", booking.listing_id)
          .maybeSingle()
        const serviceType =
          typeof listingWaiverRow?.service_type === "string" ? listingWaiverRow.service_type.trim() : ""
        const activeVersion = await resolveActiveWaiverVersionForServiceType(supabase, serviceType)
        const bookingVersion = typeof booking.waiver_version === "string" ? booking.waiver_version.trim() : ""
        const consentOk = booking.waiver_accepted === true

        if (!consentOk) {
          waiverException = {
            title: "Legal Exception",
            reason: "missing_waiver_consent",
            booking_waiver_accepted: booking.waiver_accepted ?? null,
          }
        } else if (!bookingVersion) {
          waiverException = {
            title: "Legal Exception",
            reason: "missing_waiver_version",
          }
        } else if (!activeVersion) {
          waiverException = {
            title: "Legal Exception",
            reason: "no_active_waiver_template",
            service_type: serviceType || null,
            booking_waiver_version: bookingVersion,
          }
        } else if (bookingVersion !== activeVersion) {
          waiverException = {
            title: "Legal Exception",
            reason: "waiver_version_mismatch",
            booking_waiver_version: bookingVersion,
            active_waiver_version: activeVersion,
            service_type: serviceType || null,
          }
        } else {
          waiverVerified = true
        }
      } else if (booking) {
        waiverException = {
          title: "Legal Exception",
          reason: "missing_listing_id",
        }
      }

      const now = new Date().toISOString()
      const confirmUpdate: Record<string, unknown> = {
        status: "confirmed",
      }
      if (waiverVerified) {
        confirmUpdate.waiver_accepted = true
        confirmUpdate.waiver_accepted_at = now
      }
      if (waiverException) {
        confirmUpdate.metadata = mergeBookingLegalException(booking?.metadata, waiverException)
        console.error("[Legal Exception]", {
          bookingId,
          paymentIntentId: pi.id,
          ...waiverException,
        })
      }

      const { data: statusTransition, error: bookingUpdateError } = await supabase
        .from("bookings")
        .update(confirmUpdate)
        .eq("id", bookingId)
        .neq("status", "confirmed")
        .select("id")
        .maybeSingle()

      await supabase
        .from("booked_slots")
        .update({ status: "confirmed" })
        .eq("booking_id", bookingId)

      console.log("[stripe/webhook] Booking status update attempted", {
        bookingId,
        targetStatus: "confirmed",
        bookingUpdateError: bookingUpdateError?.message ?? null,
      })

      if (bookingUpdateError) {
        console.error("[stripe/webhook] Failed to confirm booking", {
          bookingId,
          paymentIntentId: pi.id,
          error: bookingUpdateError.message,
        })
      }

      const newlyConfirmed = Boolean(statusTransition?.id)
      if (booking && !newlyConfirmed) {
        console.log("[stripe/webhook] Booking already confirmed; running idempotent post-confirm checks", {
          bookingId: booking.id,
          paymentIntentId: pi.id,
        })
      }

      if (!bookingUpdateError && newlyConfirmed && booking?.guest_id) {
        const totalChargedCents = Math.round(Number(booking.total_charged ?? 0) * 100)
        const hostPayoutCents = Math.round(Number(booking.host_payout ?? 0) * 100)
        const promoCreditsCents =
          Math.max(0, Number(booking.referral_credit_applied_cents ?? 0)) +
          Math.max(0, Number(booking.user_credit_applied_cents ?? 0))
        void recordBookingCapture(supabase, {
          bookingId: booking.id,
          guestId: booking.guest_id,
          totalChargedCents,
          hostPayoutCents,
          promoCreditsCents,
          source: "stripe_webhook:payment_intent.succeeded",
          stripeEventId: event.id,
          stripePaymentIntentId: pi.id,
        })

        // Founding hosts: their reduced-fee window starts at their first paid booking.
        // No-op for regular hosts and once the window has started.
        if (typeof booking.host_id === "string" && booking.host_id !== booking.guest_id) {
          void supabase
            .rpc("start_founding_fee_window", { p_host: booking.host_id })
            .then(({ error: windowError }) => {
              if (windowError) {
                console.error("[stripe/webhook] start_founding_fee_window failed", {
                  hostId: booking.host_id,
                  error: windowError.message,
                })
              }
            })
        }

        void processReferralConversion(booking.guest_id, booking.id)
        const appliedCredit = Number(booking.referral_credit_applied_cents ?? 0)
        if (appliedCredit > 0) {
          const { error: walletDebitError } = await supabase.rpc("increment_referral_credit", {
            p_user_id: booking.guest_id,
            p_amount_cents: -appliedCredit,
          })
          if (walletDebitError) {
            console.error("[stripe/webhook] referral wallet debit failed", {
              bookingId: booking.id,
              guestId: booking.guest_id,
              error: walletDebitError.message,
            })
          }
        }
        const appliedUserCredit = Number(booking.user_credit_applied_cents ?? 0)
        if (appliedUserCredit > 0) {
          const { data: spendResult, error: userCreditSpendError } = await supabase.rpc(
            "apply_credits_to_booking",
            {
              p_user_id: booking.guest_id,
              p_amount_cents: appliedUserCredit,
              p_booking_id: booking.id,
            }
          )
          if (userCreditSpendError) {
            console.error("[stripe/webhook] user credit ledger spend failed", {
              bookingId: booking.id,
              guestId: booking.guest_id,
              error: userCreditSpendError.message,
            })
          } else {
            let payload: { ok?: boolean; error?: string } | null = null
            if (typeof spendResult === "string") {
              try {
                payload = JSON.parse(spendResult) as { ok?: boolean; error?: string }
              } catch {
                payload = null
              }
            } else if (spendResult && typeof spendResult === "object") {
              payload = spendResult as { ok?: boolean; error?: string }
            }
            if (payload?.ok === false) {
              console.error("[stripe/webhook] user credit spend rejected", {
                bookingId: booking.id,
                guestId: booking.guest_id,
                error: payload.error ?? null,
              })
            }
          }
        }
      }

      if (!bookingUpdateError && booking?.id && booking.guest_id && booking.host_id && booking.listing_id) {
        const tags = new Set(booking.automated_messages_sent ?? [])
        const [{ data: listing }, { data: guestProfile }, { data: hostProfile }] = await Promise.all([
          supabase
            .from("listings")
            .select(
              "id, title, service_type, access_type, access_instructions, access_code_send_timing, city, state, cancellation_policy"
            )
            .eq("id", booking.listing_id)
            .maybeSingle(),
          supabase.from("profiles").select("id, full_name").eq("id", booking.guest_id).maybeSingle(),
          supabase.from("profiles").select("id, full_name").eq("id", booking.host_id).maybeSingle(),
        ])

        const [hostAuthUser, guestAuthUser] = await Promise.all([
          supabase.auth.admin.getUserById(booking.host_id),
          supabase.auth.admin.getUserById(booking.guest_id),
        ])
        const hostEmail = hostAuthUser.data.user?.email ?? null
        const guestEmail = guestAuthUser.data.user?.email ?? null
        const listingAccessType = (listing as Record<string, unknown> | null)?.access_type ?? null
        const shouldIncludeCode = isCodeAccessType(listingAccessType) && Boolean(booking.access_code)

        // Server-side GA4 purchase — fires for all users including iOS/Safari.
        if (newlyConfirmed) {
          void sendGA4Event({
            // Use guest_id as a stable client_id — GA4 MP requires one.
            clientId: booking.guest_id,
            events: [
              {
                name: "purchase",
                params: {
                  event_id: `purchase_${booking.id}`,
                  transaction_id: booking.id,
                  value: Number(booking.total_charged ?? 0),
                  currency: "USD",
                  items: [
                    {
                      item_id: booking.listing_id,
                      item_name:
                        ((listing as Record<string, unknown> | null)?.title as string | null) ?? "Thrml Session",
                      item_category:
                        ((listing as Record<string, unknown> | null)?.service_type as string | null) ?? "wellness",
                      price: Number(booking.total_charged ?? 0),
                      quantity: 1,
                    },
                  ],
                },
              },
            ],
          })
        }

        if (newsletterOptIn) {
          const { data: guestPrefsProfile } = await supabase
            .from("profiles")
            .select("notification_preferences")
            .eq("id", booking.guest_id)
            .maybeSingle()

          const mergedPrefs = normalizeNotificationPreferences({
            ...(guestPrefsProfile?.notification_preferences &&
            typeof guestPrefsProfile.notification_preferences === "object"
              ? (guestPrefsProfile.notification_preferences as Record<string, unknown>)
              : {}),
            marketing_wellness_tips: true,
          })

          await supabase
            .from("profiles")
            .update({
              newsletter_opted_in: true,
              newsletter_opted_in_at: new Date().toISOString(),
              notification_preferences: mergedPrefs,
            })
            .eq("id", booking.guest_id)
        }

        if (!tags.has("booking_confirmed_message")) {
          try {
            await sendAutomatedBookingConfirmedMessage({
              bookingId: booking.id,
              listingId: booking.listing_id,
              guestId: booking.guest_id,
              hostId: booking.host_id,
            })
            tags.add("booking_confirmed_message")
            console.log("[stripe/webhook] Confirmation message sent", { bookingId: booking.id })
          } catch (messageError) {
            const message = messageError instanceof Error ? messageError.message : "Unknown message error"
            console.error("[stripe/webhook] Non-blocking message send failure", {
              bookingId: booking.id,
              error: message,
            })
          }
        }

        if (!tags.has("booking_confirmed_host_email") || !tags.has("booking_confirmed_guest_email")) {
          const [hostEmailResult, guestEmailResult] = await Promise.all([
            tags.has("booking_confirmed_host_email")
              ? Promise.resolve({ sent: true as const })
              : sendHostBookingConfirmedEmail({
              booking_id: booking.id,
              guest_id: booking.guest_id,
              host_id: booking.host_id,
              listing_title: (listing as Record<string, unknown> | null)?.title as string | null,
              listing_access_type: typeof listingAccessType === "string" ? listingAccessType : null,
              listing_access_instructions:
                typeof (listing as Record<string, unknown> | null)?.access_instructions === "string"
                  ? ((listing as Record<string, unknown>).access_instructions as string)
                  : null,
              listing_location_label: [
                (listing as Record<string, unknown> | null)?.city,
                (listing as Record<string, unknown> | null)?.state,
              ]
                .filter((part): part is string => typeof part === "string" && part.length > 0)
                .join(", "),
              listing_cancellation_policy:
                typeof (listing as Record<string, unknown> | null)?.cancellation_policy === "string"
                  ? ((listing as Record<string, unknown>).cancellation_policy as string)
                  : null,
              session_date: booking.session_date ?? null,
              start_time: booking.start_time ?? null,
              end_time: booking.end_time ?? null,
              duration_hours: Number(booking.duration_hours ?? 1),
              guest_count: Number(booking.guest_count ?? 1),
              total_charged: Number(booking.total_charged ?? 0),
              host_payout: Number(booking.host_payout ?? 0),
              access_code: shouldIncludeCode ? booking.access_code : null,
              guest_name: guestProfile?.full_name ?? null,
              guest_email: guestEmail,
              host_name: hostProfile?.full_name ?? null,
              host_email: hostEmail,
            }),
            tags.has("booking_confirmed_guest_email")
              ? Promise.resolve({ sent: true as const })
              : sendGuestBookingConfirmedEmail({
              booking_id: booking.id,
              guest_id: booking.guest_id,
              host_id: booking.host_id,
              listing_title: (listing as Record<string, unknown> | null)?.title as string | null,
              listing_access_type: typeof listingAccessType === "string" ? listingAccessType : null,
              listing_access_code_send_timing:
                typeof (listing as Record<string, unknown> | null)?.access_code_send_timing === "string"
                  ? ((listing as Record<string, unknown>).access_code_send_timing as string)
                  : null,
              listing_access_instructions:
                typeof (listing as Record<string, unknown> | null)?.access_instructions === "string"
                  ? ((listing as Record<string, unknown>).access_instructions as string)
                  : null,
              listing_location_label: [
                (listing as Record<string, unknown> | null)?.city,
                (listing as Record<string, unknown> | null)?.state,
              ]
                .filter((part): part is string => typeof part === "string" && part.length > 0)
                .join(", "),
              listing_cancellation_policy:
                typeof (listing as Record<string, unknown> | null)?.cancellation_policy === "string"
                  ? ((listing as Record<string, unknown>).cancellation_policy as string)
                  : null,
              session_date: booking.session_date ?? null,
              start_time: booking.start_time ?? null,
              end_time: booking.end_time ?? null,
              duration_hours: Number(booking.duration_hours ?? 1),
              guest_count: Number(booking.guest_count ?? 1),
              total_charged: Number(booking.total_charged ?? 0),
              host_payout: Number(booking.host_payout ?? 0),
              access_code: shouldIncludeCode ? booking.access_code : null,
              guest_name: guestProfile?.full_name ?? null,
              guest_email: guestEmail,
              host_name: hostProfile?.full_name ?? null,
              host_email: hostEmail,
            }),
          ])
          if (hostEmailResult.sent) {
            tags.add("booking_confirmed_host_email")
          } else {
            console.warn("[stripe/webhook] Host booking confirmation email not sent", {
              bookingId: booking.id,
              error: hostEmailResult.error ?? "Unknown host confirmation email error",
            })
          }
          if (guestEmailResult.sent) {
            tags.add("booking_confirmed_guest_email")
          } else {
            console.warn("[stripe/webhook] Guest booking confirmation email not sent", {
              bookingId: booking.id,
              error: guestEmailResult.error ?? "Unknown guest confirmation email error",
            })
          }
        }

        if (tags.size !== (booking.automated_messages_sent ?? []).length) {
          await supabase
            .from("bookings")
            .update({ automated_messages_sent: Array.from(tags) })
            .eq("id", booking.id)
        }

        // Send now if the next daily run would be too late (e.g. a same-day booking).
        const accessRecord = listing as Record<string, unknown> | null
        const accessType = String(accessRecord?.access_type ?? "code").toLowerCase()
        const isCodeAccess = ["code", "lockbox", "smart_lock"].includes(accessType)
        const timing =
          isCodeAccess && typeof accessRecord?.access_code_send_timing === "string"
            ? (accessRecord.access_code_send_timing as string)
            : null
        if (
          isAccessDetailsDue({
            timing,
            startsAt: sessionInstant(booking.session_date, booking.start_time),
            nextRunAt: nextRemindersRunAt(),
          })
        ) {
          const accessResult = await sendAccessCode(booking.id)
          if (!accessResult.sent) {
            console.warn("[stripe/webhook] access details not sent", { bookingId: booking.id, error: accessResult.error })
          }
        }
      }
    }
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session
    const bookingId = session.metadata?.booking_id ?? session.metadata?.bookingId
    if (bookingId) {
      const { data: booking } = await supabase
        .from("bookings")
        .select(
          "id, guest_id, host_id, session_date, end_time, host_payout, post_session_email_sent, listings(id, title, service_type)"
        )
        .eq("id", bookingId)
        .maybeSingle()

      if (booking?.id && !booking.post_session_email_sent) {
        const [guestProfile, hostProfile] = await Promise.all([
          supabase.from("profiles").select("full_name").eq("id", booking.guest_id).maybeSingle(),
          supabase.from("profiles").select("full_name").eq("id", booking.host_id).maybeSingle(),
        ])
        const [guestAuth, hostAuth] = await Promise.all([
          supabase.auth.admin.getUserById(booking.guest_id),
          supabase.auth.admin.getUserById(booking.host_id),
        ])

        const sessionEnd = booking.end_time ? sessionInstant(booking.session_date, booking.end_time) : null
        const now = new Date()
        if (sessionEnd && !Number.isNaN(sessionEnd.getTime()) && now >= sessionEnd) {
          await sendPostSessionEmails({
            id: booking.id,
            guest_id: booking.guest_id,
            host_id: booking.host_id,
            host_payout: Number(booking.host_payout ?? 0),
            session_date: booking.session_date ?? null,
            post_session_email_sent: booking.post_session_email_sent,
            listings: Array.isArray(booking.listings)
              ? (booking.listings[0] ?? null)
              : (booking.listings as { id: string; title: string | null; service_type: string | null } | null),
            guest_profile: {
              full_name: guestProfile.data?.full_name ?? null,
              email: guestAuth.data.user?.email ?? null,
            },
            host_profile: {
              full_name: hostProfile.data?.full_name ?? null,
              email: hostAuth.data.user?.email ?? null,
            },
          })
        }
      }
    }
  }

  if (event.type === "payment_intent.amount_capturable_updated") {
    const pi = event.data.object as Stripe.PaymentIntent
    const bookingId = pi.metadata.booking_id ?? pi.metadata.bookingId
    if (bookingId) {
      const { data: booking } = await supabase
        .from("bookings")
        .select(
          "id, status, listing_id, guest_id, host_id, session_date, start_time, end_time, duration_hours, guest_count, total_charged, host_payout, confirmation_deadline, automated_messages_sent"
        )
        .eq("id", bookingId)
        .maybeSingle()

      if (booking?.id && booking.status === "pending_host" && booking.guest_id && booking.host_id && booking.listing_id) {
        // The card is authorized, so hold the slot while the host decides. Left as pending_payment it
        // expired after 15 minutes and the time showed as open again. Decline, expiry and cancel
        // delete the slot.
        const { error: holdError } = await supabase
          .from("booked_slots")
          .update({ status: "confirmed" })
          .eq("booking_id", booking.id)
          .in("status", ["pending_payment", "expired"])
        if (holdError) {
          console.error("[stripe/webhook] Could not hold slot for booking request", {
            bookingId: booking.id,
            error: holdError.message,
          })
        }
        const tags = new Set(booking.automated_messages_sent ?? [])
        if (!tags.has("request_to_book_notified")) {
          const confirmationDeadline =
            booking.confirmation_deadline ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          if (!booking.confirmation_deadline) {
            await supabase
              .from("bookings")
              .update({ confirmation_deadline: confirmationDeadline })
              .eq("id", booking.id)
          }

          const [{ data: listing }, { data: guestProfile }, { data: hostProfile }] = await Promise.all([
            supabase
              .from("listings")
              .select("id, title, service_type")
              .eq("id", booking.listing_id)
              .maybeSingle(),
            supabase.from("profiles").select("id, full_name").eq("id", booking.guest_id).maybeSingle(),
            supabase.from("profiles").select("id, full_name").eq("id", booking.host_id).maybeSingle(),
          ])

          const [hostAuthUser, guestAuthUser] = await Promise.all([
            supabase.auth.admin.getUserById(booking.host_id),
            supabase.auth.admin.getUserById(booking.guest_id),
          ])

          const [hostRequestResult, guestRequestResult, automatedMessageResult] = await Promise.allSettled([
            sendHostBookingRequestEmail({
              booking_id: booking.id,
              listing_title: (listing as Record<string, unknown> | null)?.title as string | null,
              listing_id: booking.listing_id,
              service_type: (listing as Record<string, unknown> | null)?.service_type as string | null,
              session_date: booking.session_date ?? null,
              start_time: booking.start_time ?? null,
              end_time: booking.end_time ?? null,
              guest_count: Number(booking.guest_count ?? 1),
              total_charged: Number(booking.total_charged ?? 0),
              host_payout: Number(booking.host_payout ?? 0),
              guest_id: booking.guest_id,
              guest_name: guestProfile?.full_name ?? null,
              guest_email: guestAuthUser.data.user?.email ?? null,
              host_id: booking.host_id,
              host_name: hostProfile?.full_name ?? null,
              host_email: hostAuthUser.data.user?.email ?? null,
              confirmation_deadline: confirmationDeadline,
            }),
            sendGuestBookingRequestReceivedEmail({
              booking_id: booking.id,
              listing_title: (listing as Record<string, unknown> | null)?.title as string | null,
              listing_id: booking.listing_id,
              service_type: (listing as Record<string, unknown> | null)?.service_type as string | null,
              session_date: booking.session_date ?? null,
              start_time: booking.start_time ?? null,
              end_time: booking.end_time ?? null,
              guest_count: Number(booking.guest_count ?? 1),
              total_charged: Number(booking.total_charged ?? 0),
              host_payout: Number(booking.host_payout ?? 0),
              guest_id: booking.guest_id,
              guest_name: guestProfile?.full_name ?? null,
              guest_email: guestAuthUser.data.user?.email ?? null,
              host_id: booking.host_id,
              host_name: hostProfile?.full_name ?? null,
              host_email: hostAuthUser.data.user?.email ?? null,
              confirmation_deadline: confirmationDeadline,
            }),
            sendAutomatedBookingRequestSentMessage({
              bookingId: booking.id,
              listingId: booking.listing_id,
              listingTitle:
                ((listing as Record<string, unknown> | null)?.title as string | null) ?? "your session",
              guestId: booking.guest_id,
              hostId: booking.host_id,
              hostName: hostProfile?.full_name?.split(" ")[0] ?? "your host",
              sessionDateLabel: booking.session_date
                ? new Intl.DateTimeFormat("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  }).format(new Date(`${booking.session_date}T12:00:00`))
                : "your selected date",
            }),
          ])
          const hostRequestSent =
            hostRequestResult.status === "fulfilled" && Boolean(hostRequestResult.value?.sent)
          const guestRequestSent =
            guestRequestResult.status === "fulfilled" && Boolean(guestRequestResult.value?.sent)
          const automatedMessageSent = automatedMessageResult.status === "fulfilled"

          if (hostRequestSent && guestRequestSent && automatedMessageSent) {
            tags.add("request_to_book_notified")
            await supabase
              .from("bookings")
              .update({ automated_messages_sent: Array.from(tags) })
              .eq("id", booking.id)
          } else {
            console.warn("[stripe/webhook] Request-to-book notifications incomplete; will not mark as sent", {
              bookingId: booking.id,
              hostRequestSent,
              guestRequestSent,
              automatedMessageSent,
              hostRequestError:
                hostRequestResult.status === "fulfilled"
                  ? hostRequestResult.value?.error ?? null
                  : hostRequestResult.reason instanceof Error
                    ? hostRequestResult.reason.message
                    : String(hostRequestResult.reason),
              guestRequestError:
                guestRequestResult.status === "fulfilled"
                  ? guestRequestResult.value?.error ?? null
                  : guestRequestResult.reason instanceof Error
                    ? guestRequestResult.reason.message
                    : String(guestRequestResult.reason),
              automatedMessageError:
                automatedMessageResult.status === "fulfilled"
                  ? null
                  : automatedMessageResult.reason instanceof Error
                    ? automatedMessageResult.reason.message
                    : String(automatedMessageResult.reason),
            })
          }
        }
      }
    }
  }

  if (event.type === "payment_intent.payment_failed") {
    const pi = event.data.object as Stripe.PaymentIntent
    console.log("[stripe/webhook] payment_intent.payment_failed", {
      paymentIntentId: pi.id,
      paymentIntentStatus: pi.status,
      metadata: pi.metadata,
    })
    await supabase
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("stripe_payment_intent_id", pi.id)
      .in("status", ["pending", "pending_host"])

    await supabase
      .from("booked_slots")
      .delete()
      .eq("booking_id", pi.metadata.booking_id ?? pi.metadata.bookingId ?? "")
  }

  if (event.type === "payment_intent.canceled") {
    const pi = event.data.object as Stripe.PaymentIntent
    await supabase
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("stripe_payment_intent_id", pi.id)
      .in("status", ["pending", "pending_host"])

    await supabase
      .from("booked_slots")
      .delete()
      .eq("booking_id", pi.metadata.booking_id ?? pi.metadata.bookingId ?? "")
  }

  if (event.type === "account.updated") {
    const account = event.data.object as Stripe.Account
    console.log("[stripe/webhook] account.updated", {
      accountId: account.id,
      detailsSubmitted: account.details_submitted,
      payoutsEnabled: account.payouts_enabled,
      chargesEnabled: account.charges_enabled,
    })
    await supabase
      .from("profiles")
      .update({
        stripe_onboarding_complete: Boolean(account.details_submitted),
        stripe_payouts_enabled: Boolean(account.payouts_enabled),
        stripe_charges_enabled: Boolean(account.charges_enabled),
        stripe_connect_updated_at: new Date().toISOString(),
      })
      .eq("stripe_account_id", account.id)
  }

  if (event.type === "identity.verification_session.verified") {
    const session = event.data.object as Stripe.Identity.VerificationSession
    const profileId = session.metadata?.profile_id
    if (typeof profileId === "string" && profileId.length > 0) {
      const { data: existingLog } = await supabase
        .from("verification_sessions")
        .select("id")
        .eq("stripe_verification_id", session.id)
        .eq("status", "verified")
        .maybeSingle()

      // Marks the profile verified and puts approved listings that were waiting on it live.
      await markIdentityVerified(supabase, profileId)

      if (!existingLog?.id) {
        await supabase.from("verification_sessions").insert({
          profile_id: profileId,
          stripe_verification_id: session.id,
          status: "verified",
          type: session.type ?? "document",
          failure_reason: null,
          raw_event: { stripe_event_id: event.id, type: event.type },
        })

        const [{ data: authUser }, { data: profileRow }] = await Promise.all([
          supabase.auth.admin.getUserById(profileId),
          supabase.from("profiles").select("full_name").eq("id", profileId).maybeSingle(),
        ])
        const email = authUser.user?.email ?? undefined
        void fireServerEvent(
          "host_verified",
          { email, externalId: profileId },
          { profile_id: profileId },
          { eventId: `host_verified_${event.id}` }
        )

        const { sendHostIdentityVerifiedEmail } = await import("@/lib/emails/host-identity")
        void sendHostIdentityVerifiedEmail({
          profileId,
          fullName: typeof profileRow?.full_name === "string" ? profileRow.full_name : null,
        }).catch((err) => {
          console.error("[stripe/webhook] host identity verified email failed", err)
        })
      }
    } else {
      console.warn("[stripe/webhook] identity.verification_session.verified missing profile_id metadata", {
        sessionId: session.id,
      })
    }
  }

  if (event.type === "identity.verification_session.requires_input") {
    const session = event.data.object as Stripe.Identity.VerificationSession
    const profileId = session.metadata?.profile_id
    const lastErr = session.last_error
    const failureReason =
      typeof lastErr?.code === "string"
        ? lastErr.code
        : typeof lastErr === "object" && lastErr && "message" in lastErr
          ? String((lastErr as { message?: string }).message ?? "")
          : null
    if (typeof profileId === "string" && profileId.length > 0) {
      await supabase
        .from("profiles")
        .update({ id_verification_status: "requires_input" })
        .eq("id", profileId)

      await supabase.from("verification_sessions").insert({
        profile_id: profileId,
        stripe_verification_id: session.id,
        status: "requires_input",
        type: session.type ?? "document",
        failure_reason: failureReason,
        raw_event: { stripe_event_id: event.id, type: event.type, last_error: lastErr ?? null },
      })

      const { data: profileRow } = await supabase
        .from("profiles")
        .select("full_name, id_verified")
        .eq("id", profileId)
        .maybeSingle()
      if (!profileRow?.id_verified) {
        const { sendHostIdentityRequiresInputEmail } = await import("@/lib/emails/host-identity")
        void sendHostIdentityRequiresInputEmail({
          profileId,
          fullName: typeof profileRow?.full_name === "string" ? profileRow.full_name : null,
        }).catch((err) => {
          console.error("[stripe/webhook] host identity requires_input email failed", err)
        })
      }
    }
  }

  if (event.type === "identity.verification_session.canceled") {
    const session = event.data.object as Stripe.Identity.VerificationSession
    const profileId = session.metadata?.profile_id
    if (typeof profileId === "string" && profileId.length > 0) {
      await supabase.from("profiles").update({ id_verification_status: "canceled" }).eq("id", profileId)

      await supabase.from("verification_sessions").insert({
        profile_id: profileId,
        stripe_verification_id: session.id,
        status: "canceled",
        type: session.type ?? "document",
        failure_reason: null,
        raw_event: { stripe_event_id: event.id, type: event.type },
      })
    }
  }

  console.log("[stripe/webhook] Webhook request handled successfully")
  return NextResponse.json({ received: true })
}
