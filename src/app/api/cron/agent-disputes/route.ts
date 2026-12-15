import { NextRequest, NextResponse } from "next/server"

import { classifyDispute, SAFETY_REFUND_HOLD_HOURS, type BookingContext } from "@/lib/disputes/classifier"
import { executeResolution } from "@/lib/disputes/executor"
import { notifyHumanReviewEscalation } from "@/lib/disputes/notify-human-review"
import { releaseExpiredSafetyHolds } from "@/lib/disputes/safety-hold"
import { hoursUntilSession, parseSessionStart } from "@/lib/cancellations"
import { createAdminClient } from "@/lib/supabase/admin"

function cronAuth(req: NextRequest) {
  return (
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace("Bearer ", "") ??
    null
  )
}

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || cronAuth(req) !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const supabase = createAdminClient()
  const results = { evaluated: 0, auto_resolved: 0, flagged_human: 0, errors: 0, safety_holds_released: 0 }
  const runStart = Date.now()
  const { data: runRow } = await supabase
    .from("agent_runs")
    .insert({ agent_name: "disputes", status: "running" })
    .select("id").single()
  const runId = runRow?.id ?? null

  // Load active policy — if is_active is false the agent is disabled
  const { data: policyRow } = await supabase
    .from("agent_policies")
    .select("content, is_active")
    .eq("policy_key", "dispute_resolution_v1")
    .maybeSingle()

  if (!policyRow?.is_active) {
    if (runId) await supabase.from("agent_runs").update({ status: "skipped", completed_at: new Date().toISOString() }).eq("id", runId)
    return NextResponse.json({ ok: true, message: "Dispute agent is disabled; skipping run" })
  }

  const policyText = policyRow.content ?? "No policy found. Flag all for human review."

  // Safety refunds whose 24-hour review hold has ended and that nobody acted on.
  const holds = await releaseExpiredSafetyHolds(supabase)
  results.safety_holds_released = holds.released
  results.errors += holds.errors

  const { data: tickets } = await supabase
    .from("support_requests")
    .select("*")
    .eq("status", "open")
    .is("agent_run_at", null)
    .order("created_at", { ascending: true })
    .limit(20)

  if (!tickets?.length) {
    if (runId) await supabase.from("agent_runs").update({ status: "success", completed_at: new Date().toISOString(), duration_ms: Date.now() - runStart, results }).eq("id", runId)
    return NextResponse.json({ ok: true, message: "No open tickets to process", ...results })
  }

  for (const ticket of tickets) {
    try {
      results.evaluated++

      const { data: claimed, error: claimErr } = await supabase
        .from("support_requests")
        .update({ status: "pending_agent", agent_run_at: new Date().toISOString() })
        .eq("id", ticket.id)
        .eq("status", "open")
        .is("agent_run_at", null)
        .select("id")
        .maybeSingle()

      if (claimErr) {
        throw claimErr
      }
      if (!claimed?.id) {
        continue
      }

      let bookingContext: BookingContext = {
        booking_id: ticket.booking_id ?? null,
        guest_id: typeof ticket.user_id === "string" ? ticket.user_id : null,
        booking_status: null,
        total_charged: 0,
        session_date: null,
        start_time: null,
        hours_until_session: null,
        cancellation_policy: null,
        guest_dispute_count: 0,
        host_dispute_count: 0,
        host_cancellation_count: 0,
        has_safety_mention: false,
      }

      if (ticket.booking_id) {
        const { data: booking } = await supabase
          .from("bookings")
          .select(
            "id, status, total_charged, session_date, start_time, host_id, guest_id, listings(cancellation_policy)"
          )
          .eq("id", ticket.booking_id)
          .maybeSingle()

        if (booking) {
          const sessionStart = parseSessionStart(booking.session_date, booking.start_time)
          const hoursUntil = sessionStart ? hoursUntilSession(sessionStart) : null

          let guestCount = 0
          if (booking.guest_id) {
            const { count } = await supabase
              .from("support_requests")
              .select("id", { count: "exact", head: true })
              .eq("user_id", booking.guest_id)
              .gte("created_at", new Date(Date.now() - 90 * 86400000).toISOString())
            guestCount = count ?? 0
          }

          const { data: hostBookingRows } = await supabase
            .from("bookings")
            .select("id")
            .eq("host_id", booking.host_id)
            .limit(800)
          const hostBookingIds = (hostBookingRows ?? []).map((r) => r.id).filter(Boolean)
          let hostCount = 0
          if (hostBookingIds.length > 0) {
            const { count } = await supabase
              .from("support_requests")
              .select("id", { count: "exact", head: true })
              .in("booking_id", hostBookingIds)
              .gte("created_at", new Date(Date.now() - 90 * 86400000).toISOString())
            hostCount = count ?? 0
          }

          const { count: hostCancelCount } = await supabase
            .from("bookings")
            .select("id", { count: "exact", head: true })
            .eq("host_id", booking.host_id)
            .eq("status", "cancelled")
            .gte("updated_at", new Date(Date.now() - 30 * 86400000).toISOString())

          const listingsRel = booking.listings as
            | Record<string, unknown>
            | Record<string, unknown>[]
            | null
          const cancellationPolicy = Array.isArray(listingsRel)
            ? ((listingsRel[0] as Record<string, unknown> | undefined)?.cancellation_policy as string | undefined) ??
              null
            : ((listingsRel as Record<string, unknown> | null)?.cancellation_policy as string | undefined) ?? null

          // Requests that were declined, expired or never accepted only ever had a card hold,
          // so nothing was charged and there's nothing to refund.
          const neverCharged = ["declined", "expired", "pending_host", "pending"].includes(String(booking.status))
          bookingContext = {
            booking_id: booking.id,
            guest_id: typeof booking.guest_id === "string" ? booking.guest_id : bookingContext.guest_id,
            booking_status: booking.status,
            total_charged: neverCharged ? 0 : Number(booking.total_charged ?? 0),
            session_date: booking.session_date ?? null,
            start_time: booking.start_time ?? null,
            hours_until_session: hoursUntil,
            cancellation_policy: cancellationPolicy,
            guest_dispute_count: guestCount,
            host_dispute_count: hostCount,
            host_cancellation_count: hostCancelCount ?? 0,
            has_safety_mention: false,
          }
        }
      }

      const safetyKeywords = [
        "unsafe",
        "hurt",
        "injured",
        "dangerous",
        "emergency",
        "assault",
        "harassment",
        "threat",
        "scared",
        "safety",
        // Sauna-specific harm: burns, smoke, fire, fainting, slips.
        "burn",
        "injur",
        "caught fire",
        "on fire",
        "smoke",
        "faint",
        "passed out",
        "dizzy",
        "slipped",
        "bleeding",
        "ambulance",
        "hospital",
        "911",
      ]
      bookingContext.has_safety_mention = safetyKeywords.some((k) =>
        (ticket.message as string | null)?.toLowerCase().includes(k)
      )

      if (bookingContext.has_safety_mention) {
        // Earlier safety tickets from the same guest (by account, or by email for guests not signed in).
        const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString()
        const guestKey = bookingContext.guest_id ?? (ticket.user_id as string | null) ?? null
        let priorQuery = supabase
          .from("support_requests")
          .select("id", { count: "exact", head: true })
          .eq("dispute_type", "safety_injury")
          .neq("id", ticket.id)
          .gte("created_at", yearAgo)
        const guestEmail = String(ticket.email ?? "").trim()
        if (guestKey || guestEmail) {
          priorQuery = guestKey ? priorQuery.eq("user_id", guestKey) : priorQuery.ilike("email", guestEmail)
          const { count: priorSafety } = await priorQuery
          bookingContext.guest_prior_safety_claims = priorSafety ?? 0
        }
      }

      const ticketNumberStr =
        typeof ticket.ticket_number === "string" && ticket.ticket_number
          ? ticket.ticket_number
          : String(ticket.id)

      const classification = await classifyDispute(
        {
          subject: ticket.subject ?? "",
          message: ticket.message ?? "",
          name: ticket.name ?? "",
          email: ticket.email ?? "",
          ticket_number: ticketNumberStr,
        },
        bookingContext,
        policyText
      )

      const { data: decisionRow, error: decisionError } = await supabase
        .from("dispute_decisions")
        .insert({
          support_request_id: ticket.id,
          ticket_number: ticket.ticket_number ?? ticketNumberStr,
          booking_id: bookingContext.booking_id,
          booking_status: bookingContext.booking_status,
          total_charged: bookingContext.total_charged,
          session_date: bookingContext.session_date,
          hours_until_session: bookingContext.hours_until_session,
          cancellation_policy: bookingContext.cancellation_policy,
          dispute_category: classification.dispute_category,
          confidence: classification.confidence,
          classification_reasoning: classification.classification_reasoning,
          recommended_action: classification.recommended_action,
          refund_amount: classification.refund_amount,
          refund_pct: classification.refund_pct,
          host_penalty_pct: classification.host_penalty_pct,
          requires_human_review: classification.requires_human_review,
          human_review_reason: classification.human_review_reason,
          claude_raw_response: classification.raw_response,
        })
        .select("id")
        .single()

      if (decisionError) {
        console.error("[agent-disputes] decision insert failed", ticket.id, decisionError.message)
        throw decisionError
      }

      const holdSafetyRefund =
        classification.dispute_category === "safety_injury" &&
        classification.recommended_action === "full_refund" &&
        classification.refund_amount > 0
      await supabase
        .from("support_requests")
        .update({
          dispute_type: classification.dispute_category,
          ...(holdSafetyRefund
            ? { refund_hold_until: new Date(Date.now() + SAFETY_REFUND_HOLD_HOURS * 3_600_000).toISOString() }
            : {}),
        })
        .eq("id", ticket.id)

      const execution = await executeResolution(
        ticket.id,
        ticketNumberStr,
        bookingContext,
        classification,
        ticket.email ?? "",
        ticket.name ?? ""
      )

      if (decisionRow?.id) {
        await supabase
          .from("dispute_decisions")
          .update({
            action_taken: execution.action_taken,
            action_executed: execution.action_executed,
            execution_error: execution.execution_error,
            stripe_refund_id: execution.stripe_refund_id,
          })
          .eq("id", decisionRow.id)
      }

      const { data: statusRow } = await supabase
        .from("support_requests")
        .select("status")
        .eq("id", ticket.id)
        .maybeSingle()

      if (statusRow?.status === "agent_resolved") {
        results.auto_resolved++
      } else {
        if (statusRow?.status === "pending_agent") {
          await supabase
            .from("support_requests")
            .update({ status: "pending_human", resolution_source: "agent_draft" })
            .eq("id", ticket.id)
            .eq("status", "pending_agent")
        }

        const { data: finalStatusRow } = await supabase
          .from("support_requests")
          .select("status")
          .eq("id", ticket.id)
          .maybeSingle()

        if (finalStatusRow?.status === "pending_human") {
          await notifyHumanReviewEscalation({
            supportRequestId: ticket.id,
            ticketNumber: ticketNumberStr,
            subject: (ticket.subject as string | null) ?? "",
            name: (ticket.name as string | null) ?? "",
            email: (ticket.email as string | null) ?? "",
            bookingId: bookingContext.booking_id,
            classification,
            executionAction: execution.action_taken,
            executionError: execution.execution_error,
          })
        }

        results.flagged_human++
      }
    } catch (err) {
      results.errors++
      console.error("[agent-disputes] ticket error", ticket.id, err)
      const { data: current } = await supabase
        .from("support_requests")
        .select("status, resolution_email_sent_at")
        .eq("id", ticket.id)
        .maybeSingle()

      const leaveResolved =
        current?.status === "agent_resolved" ||
        current?.status === "closed" ||
        Boolean(current?.resolution_email_sent_at)

      if (!leaveResolved) {
        const { error: resetErr } = await supabase
          .from("support_requests")
          .update({ status: "open", agent_run_at: null })
          .eq("id", ticket.id)
        if (resetErr) {
          console.error("[agent-disputes] reset ticket failed", ticket.id, resetErr.message)
        }
      }
    }
  }

  if (runId) await supabase.from("agent_runs").update({
    status: "success", completed_at: new Date().toISOString(),
    duration_ms: Date.now() - runStart, results,
  }).eq("id", runId)
  return NextResponse.json({ ok: true, ...results })
}
