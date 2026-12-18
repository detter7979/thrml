import { renderThrmlEmail, buildPlainText } from "@/lib/emails/render-layout"
import { sendEmail } from "@/lib/emails/send"
import { persistBookingRefund } from "@/lib/finance/booking-refund"
import { reverseHostTransferForRefund } from "@/lib/payouts/host-payouts"
import { createAdminClient } from "@/lib/supabase/admin"
import { addTicketMessage } from "@/lib/support-attachments/thread"
import { stripe } from "@/lib/stripe"

import type { BookingContext, ClassificationResult } from "./classifier"
import { isSafetyInjuryCategory, runSafetyIncidentFollowUp } from "./safety-incident-followup"

export type ExecutionResult = {
  action_taken: string
  action_executed: boolean
  execution_error: string | null
  stripe_refund_id: string | null
  safety_followup_errors?: string[]
}

export type ExecuteResolutionOptions = {
  /** When true, run resolution even if confidence is not high or human review was required (admin approval). */
  bypassAutoGate?: boolean
}

async function markResolutionEmailSent(supportRequestId: string) {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from("support_requests")
    .update({ resolution_email_sent_at: new Date().toISOString() })
    .eq("id", supportRequestId)
    .is("resolution_email_sent_at", null)

  if (error) {
    console.error("[dispute-executor] resolution_email_sent_at update failed", error.message)
  }
}

export async function executeResolution(
  supportRequestId: string,
  ticketNumber: string,
  booking: BookingContext,
  classification: ClassificationResult,
  userEmail: string,
  userName: string,
  options?: ExecuteResolutionOptions
): Promise<ExecutionResult> {
  const supabase = createAdminClient()
  const { data: ticketMeta } = await supabase
    .from("support_requests")
    .select("resolution_email_sent_at")
    .eq("id", supportRequestId)
    .maybeSingle()
  const resolutionEmailAlreadySent = Boolean(ticketMeta?.resolution_email_sent_at)

  let stripeRefundId: string | null = null
  let executionError: string | null = null
  let actionTaken: string = classification.recommended_action
  let executed = false
  const bypassAutoGate = options?.bypassAutoGate === true
  let safetyFollowupErrors: string[] = []

  if (!bypassAutoGate && (classification.confidence !== "high" || classification.requires_human_review)) {
    return {
      action_taken: "flagged_for_human_review",
      action_executed: false,
      execution_error: null,
      stripe_refund_id: null,
    }
  }

  try {
    if (
      classification.refund_amount > 0 &&
      booking.booking_id &&
      (classification.recommended_action === "full_refund" ||
        classification.recommended_action === "partial_refund")
    ) {
      try {
        const { data: bookingRow } = await supabase
          .from("bookings")
          .select("stripe_payment_intent_id, total_charged, refunded_amount, service_fee, stripe_transfer_id, payout_amount, payout_reversed_amount")
          .eq("id", booking.booking_id)
          .maybeSingle()

        const paymentIntentId = bookingRow?.stripe_payment_intent_id as string | null | undefined

        if (paymentIntentId) {
          const maxRefundableCents = Math.round(Number(bookingRow?.total_charged ?? 0) * 100)
          const alreadyRefundedCents = Math.round(Number(bookingRow?.refunded_amount ?? 0) * 100)
          const remainingCents = Math.max(0, maxRefundableCents - alreadyRefundedCents)
          // A "full refund" on a booking that was already partly refunded (for example a late
          // cancellation) refunds what's left, instead of failing for exceeding the charge.
          const requestedCents = Math.round(classification.refund_amount * 100)
          const refundAmountCents =
            classification.recommended_action === "full_refund" ? Math.min(requestedCents, remainingCents) : requestedCents
          if (refundAmountCents <= 0) {
            await supabase
              .from("support_requests")
              .update({ status: "pending_human", resolution_source: "agent_draft" })
              .eq("id", supportRequestId)
            return {
              action_taken: "refund_needs_manual",
              action_executed: false,
              execution_error: "Booking was already fully refunded; nothing left to refund",
              stripe_refund_id: null,
            }
          }
          if (refundAmountCents !== requestedCents) {
            classification = { ...classification, refund_amount: refundAmountCents / 100 }
          }
          if (refundAmountCents > 0 && alreadyRefundedCents + refundAmountCents <= maxRefundableCents) {
            const refund = await stripe.refunds.create({
              payment_intent: paymentIntentId,
              amount: refundAmountCents,
              reason: "requested_by_customer",
              metadata: {
                support_ticket: ticketNumber,
                dispute_category: classification.dispute_category,
                auto_resolved: bypassAutoGate ? "human_approved" : "true",
              },
            })
            stripeRefundId = refund.id
            actionTaken = `refund_issued_${refund.id}`

            const persisted = await persistBookingRefund(supabase, {
              bookingId: booking.booking_id,
              additionalRefundDollars: classification.refund_amount,
              stripeRefundId: refund.id,
              source: bypassAutoGate ? "dispute_human_approved" : "dispute_auto",
              restorePromoCredits: true,
            })
            if (!persisted.ok) {
              executionError = persisted.error
              actionTaken = "refund_failed"
            } else if (bookingRow?.stripe_transfer_id && !isSafetyInjuryCategory(classification)) {
              // The host was already paid: take back their share. Safety refunds are a goodwill
              // step pending review, so they don't claw back from the host automatically.
              await reverseHostTransferForRefund(
                supabase,
                stripe,
                { id: booking.booking_id, ...bookingRow } as Parameters<typeof reverseHostTransferForRefund>[2],
                refundAmountCents
              )
            }
          } else if (alreadyRefundedCents + refundAmountCents > maxRefundableCents) {
            executionError = "Refund would exceed total charged; queued for manual processing"
            actionTaken = "refund_needs_manual"
            await supabase
              .from("support_requests")
              .update({ status: "pending_human", resolution_source: "agent_draft" })
              .eq("id", supportRequestId)
            return {
              action_taken: actionTaken,
              action_executed: false,
              execution_error: executionError,
              stripe_refund_id: null,
            }
          }
        } else {
          executionError = "No payment intent found for booking; refund queued for manual processing"
          actionTaken = "refund_needs_manual"
          await supabase
            .from("support_requests")
            .update({ status: "pending_human", resolution_source: "agent_draft" })
            .eq("id", supportRequestId)
          return {
            action_taken: actionTaken,
            action_executed: false,
            execution_error: executionError,
            stripe_refund_id: null,
          }
        }
      } catch (refundErr) {
        executionError =
          refundErr instanceof Error ? refundErr.message : "Stripe refund failed"
        actionTaken = "refund_failed"
        await supabase
          .from("support_requests")
          .update({ status: "pending_human", resolution_source: "agent_draft" })
          .eq("id", supportRequestId)
        return {
          action_taken: actionTaken,
          action_executed: false,
          execution_error: executionError,
          stripe_refund_id: null,
        }
      }
    }

    if (booking.booking_id && classification.dispute_category === "host_no_show") {
      try {
        await supabase
          .from("bookings")
          .update({ status: "cancelled" })
          .eq("id", booking.booking_id)
          .eq("status", "confirmed")
      } catch {
        /* non-fatal */
      }
    }

    try {
      await supabase
        .from("support_requests")
        .update({
          status: "agent_resolved",
          resolution_source: bypassAutoGate ? "human_approved" : "agent_auto",
          resolved_at: new Date().toISOString(),
        })
        .eq("id", supportRequestId)
    } catch (updateErr) {
      executionError =
        updateErr instanceof Error ? updateErr.message : "Failed to update support request"
      throw updateErr
    }

    executed = true

    const refundIssued =
      Boolean(stripeRefundId) ||
      (classification.recommended_action === "full_refund" &&
        classification.refund_amount <= 0 &&
        !executionError)

    if (
      isSafetyInjuryCategory(classification) &&
      refundIssued &&
      booking.booking_id &&
      booking.guest_id
    ) {
      const followUp = await runSafetyIncidentFollowUp({
        supabase,
        supportRequestId,
        ticketNumber,
        bookingId: booking.booking_id,
        reporterUserId: booking.guest_id,
        guestEmail: userEmail,
        guestName: userName,
        refundAmount: classification.refund_amount,
      })
      safetyFollowupErrors = followUp.errors
      if (followUp.errors.length) {
        console.error("[dispute-executor] safety incident follow-up had errors", followUp.errors)
      }
    }

    if (!isSafetyInjuryCategory(classification)) {
      if (resolutionEmailAlreadySent) {
        console.info("[dispute-executor] skipping duplicate resolution email", {
          supportRequestId,
          ticketNumber,
        })
      } else {
        const toAddress =
          process.env.NODE_ENV === "production" ? userEmail : (process.env.RESEND_TEST_TO_EMAIL ?? userEmail)

        const resolutionLayout = buildResolutionLayout(userName, ticketNumber, classification)
        const html = await renderThrmlEmail(resolutionLayout)
        const text = buildPlainText(resolutionLayout)

        const emailResult = await sendEmail({
          to: toAddress,
          subject: `Resolved: ${ticketNumber}`,
          html,
          text,
        }).catch((err): { sent: false; error: string } => {
          const message = err instanceof Error ? err.message : "Resolution email failed"
          console.error("[dispute-executor] resolution email failed", message)
          return { sent: false, error: message }
        })

        if (emailResult.sent) {
          await markResolutionEmailSent(supportRequestId)
          await addTicketMessage(supabase, {
            ticketId: supportRequestId,
            author: "thrml",
            channel: "email",
            body: classification.suggested_reply,
          })
        }
      }
    }
  } catch (err) {
    executionError = err instanceof Error ? err.message : "Unknown execution error"
    executed = false
    const { error: fallbackUpdErr } = await supabase
      .from("support_requests")
      .update({ status: "pending_human", resolution_source: "agent_draft" })
      .eq("id", supportRequestId)
    if (fallbackUpdErr) {
      console.error("[dispute-executor] pending_human fallback failed", fallbackUpdErr.message)
    }
  }

  return {
    action_taken: actionTaken,
    action_executed: executed,
    execution_error: executionError,
    stripe_refund_id: stripeRefundId,
    safety_followup_errors: safetyFollowupErrors.length ? safetyFollowupErrors : undefined,
  }
}

function buildResolutionLayout(name: string, ticket: string, c: ClassificationResult) {
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://usethrml.com"
  const safeReply = c.suggested_reply
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>")

  return {
    preview: `Your request ${ticket} is resolved`,
    kicker: "Support",
    title: "Your request is resolved.",
    greeting: `Hi ${name},`,
    paragraphs: [`We've looked into ticket ${ticket}. Here's our reply:`],
    contentHtml: `
      <div class="t-panel t-text" style="margin:4px 0 18px;padding:16px 20px;background:#FFFFFF;border:1px solid #DDD4C8;border-radius:16px;color:#5A4A3F;font-size:15px;line-height:1.6;">
        ${safeReply}
      </div>
      ${
        c.refund_amount > 0
          ? `<p class="t-ink" style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1A1410;font-weight:500;">We've issued a refund of $${c.refund_amount.toFixed(2)}. It usually shows on your statement within 5 to 10 business days.</p>`
          : ""
      }`,
    cta: { label: "Visit support", href: `${APP_URL}/support` },
  }
}
