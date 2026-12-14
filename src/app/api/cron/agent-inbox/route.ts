import { NextRequest, NextResponse } from "next/server"

import { callAgentJson } from "@/lib/agent/claude"
import { createAdminClient } from "@/lib/supabase/admin"
import { syncTicketEmailReplies } from "@/lib/support-attachments/email-sync"
import { TICKET_NUMBER_PATTERN } from "@/lib/support-attachments/thread"
import { getZohoMessageText, getZohoSession, markZohoMessageRead, searchZohoMessages } from "@/lib/zoho/mail"

function cronAuth(req: NextRequest) {
  return (
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace("Bearer ", "") ??
    null
  )
}

type EmailCategory =
  | "support_request" | "host_inquiry" | "partnership"
  | "spam" | "internal" | "other"

type ClassifiedEmail = {
  category: EmailCategory
  draft_reply: string | null
  reasoning: string
}

// ── Main handler ───────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || cronAuth(req) !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const admin = createAdminClient()
  const runStart = Date.now()
  const { data: runRow } = await admin
    .from("agent_runs")
    .insert({ agent_name: "inbox", status: "running" })
    .select("id").single()
  const runId = runRow?.id ?? null

  const results = { processed: 0, ticket_replies: 0, support: 0, host_inquiry: 0, partnership: 0, spam: 0, other: 0, errors: 0 }

  try {
    // Check if Zoho is configured (env or Supabase)
    const hasEnvCreds = !!(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET)
    const { count: hasSupaCreds } = await admin
      .from("platform_settings")
      .select("key", { count: "exact", head: true })
      .in("key", ["zoho_client_id", "zoho_client_secret"])
    if (!hasEnvCreds && (hasSupaCreds ?? 0) < 2) {
      if (runId) await admin.from("agent_runs").update({
        status: "skipped", completed_at: new Date().toISOString(),
        results: { reason: "ZOHO_CLIENT_ID or ZOHO_CLIENT_SECRET not set" },
      }).eq("id", runId)
      return NextResponse.json({ ok: true, skipped: true, reason: "Zoho not configured" })
    }

    const session = await getZohoSession(admin)
    if (!session) {
      throw new Error("Could not get a Zoho session: check zoho_refresh_token and zoho_account_id in platform_settings")
    }

    // Emailed replies to tickets join their threads (read or unread, deduplicated).
    const ticketSync = await syncTicketEmailReplies(admin, { force: true })
    results.ticket_replies = ticketSync.added
    if (!ticketSync.ok && ticketSync.error) throw new Error(ticketSync.error)

    // Triage of other new mail (classify, draft replies, open tickets) never ran before
    // because the old Zoho calls failed silently. It stays off until INBOX_TRIAGE_ENABLED=true.
    // Only new mail from the last 3 days, so an old unread backlog is never bulk-classified.
    const messages =
      process.env.INBOX_TRIAGE_ENABLED === "true"
        ? await searchZohoMessages(session, "newMails", { sinceMs: Date.now() - 3 * 24 * 60 * 60 * 1000, limit: 20 })
        : []

    for (const msg of messages) {
      try {
        results.processed++
        const body = (await getZohoMessageText(session, msg.folderId, msg.messageId)).replace(/\s+/g, " ").slice(0, 2000)
        const fromEmail = msg.fromAddress ?? ""
        const subject = msg.subject ?? "(no subject)"

        // Skip internal notifications silently
        const internalDomains = ["stripe.com", "supabase.io", "resend.com", "vercel.com", "github.com", "zoho.com"]
        if (internalDomains.some(d => fromEmail.includes(d))) {
          await markZohoMessageRead(session, msg.messageId)
          continue
        }

        // Ticket replies were handled by syncTicketEmailReplies above.
        if (TICKET_NUMBER_PATTERN.test(subject)) {
          await markZohoMessageRead(session, msg.messageId)
          continue
        }

        // Classify with Claude
        const classified = await callAgentJson<ClassifiedEmail>({
          skill: "email-inbox",
          maxTokens: 600,
          prompt: `Classify this email and draft a reply if needed.

FROM: ${fromEmail}
SUBJECT: ${subject}
BODY: ${body || msg.summary || "(no body)"}

Return JSON:
{
  "category": "<support_request|host_inquiry|partnership|spam|internal|other>",
  "draft_reply": "<reply text or null if no reply needed>",
  "reasoning": "<one sentence>"
}`,
        })

        const category = classified?.category ?? "other"
        const draftReply = classified?.draft_reply ?? null

        // Route based on category
        if (category === "spam" || category === "internal") {
          await markZohoMessageRead(session, msg.messageId)
          results.other++
          continue
        }

        // Save draft reply
        if (draftReply) {
          await admin.from("inbox_drafts").insert({
            zoho_message_id: msg.messageId,
            from_email: fromEmail,
            from_name: msg.sender ?? null,
            subject,
            original_body: body.slice(0, 5000),
            category,
            draft_reply: draftReply,
            send_to: fromEmail,
          })
        }

        // Additional routing
        if (category === "support_request") {
          results.support++
          await admin.from("support_requests").insert({
            name: msg.sender ?? fromEmail,
            email: fromEmail,
            subject,
            message: body.slice(0, 3000),
            status: "open",
          })
        } else if (category === "host_inquiry") {
          results.host_inquiry++
          await admin.from("ops_alerts").insert({
            severity: "INFO", category: "inbox",
            message: `Host inquiry from ${fromEmail}: "${subject}"`,
            details: { from: fromEmail, subject, message_id: msg.messageId },
          })
        } else if (category === "partnership") {
          results.partnership++
          await admin.from("ops_alerts").insert({
            severity: "INFO", category: "inbox",
            message: `Partnership/PR inquiry from ${fromEmail}: "${subject}"`,
            details: { from: fromEmail, subject, message_id: msg.messageId },
          })
        } else {
          results.other++
          await admin.from("ops_alerts").insert({
            severity: "INFO", category: "inbox",
            message: `Unclassified email from ${fromEmail}: "${subject}"`,
            details: { from: fromEmail, subject, category, reasoning: classified?.reasoning },
          })
        }

        await markZohoMessageRead(session, msg.messageId)
      } catch (msgErr) {
        results.errors++
        console.error("[agent-inbox] message error", msg.messageId, msgErr)
      }
    }

    if (runId) await admin.from("agent_runs").update({
      status: "success", completed_at: new Date().toISOString(),
      duration_ms: Date.now() - runStart, results,
    }).eq("id", runId)

    return NextResponse.json({ ok: true, ...results })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    if (runId) await admin.from("agent_runs").update({
      status: "error", completed_at: new Date().toISOString(),
      duration_ms: Date.now() - runStart, error_message: msg,
    }).eq("id", runId)
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
