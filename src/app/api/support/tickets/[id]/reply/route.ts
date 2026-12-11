import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { renderThrmlEmailPair } from "@/lib/emails/render-layout"
import { resolveResendFrom, sendEmail } from "@/lib/emails/send"
import { rateLimit } from "@/lib/rate-limit"
import { sanitizeText } from "@/lib/sanitize"
import { addTicketMessage } from "@/lib/support-attachments/thread"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const schema = z.object({ body: z.string().min(2).max(2000) })
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://usethrml.com"

/** A signed-in user adds a reply to their own ticket from the dashboard. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, { maxRequests: 10, windowMs: 15 * 60 * 1000, identifier: "support-reply" })
  if (limited) return limited

  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Write a message first." }, { status: 400 })
  const body = sanitizeText(parsed.data.body)
  if (body.length < 2) return NextResponse.json({ error: "Write a message first." }, { status: 400 })

  const admin = createAdminClient()
  const { data: ticket } = await admin
    .from("support_requests")
    .select("id, ticket_number, subject, status, name, email, user_id")
    .eq("id", id)
    .maybeSingle()
  if (!ticket || ticket.user_id !== user.id) {
    return NextResponse.json({ error: "We couldn't find that request." }, { status: 404 })
  }

  const saved = await addTicketMessage(admin, { ticketId: ticket.id, author: "user", channel: "web", body })
  if (!saved) return NextResponse.json({ error: "Couldn't send your reply. Please try again." }, { status: 500 })

  // A reply on a finished ticket puts it back in front of the team.
  const reopened = ["agent_resolved", "resolved", "closed"].includes(String(ticket.status))
  if (reopened) {
    await admin.from("support_requests").update({ status: "pending_human" }).eq("id", ticket.id)
  }

  const supportRecipient =
    process.env.SUPPORT_EMAIL?.trim() || (process.env.NODE_ENV === "production" ? "hello@usethrml.com" : "")
  if (supportRecipient) {
    const ticketNumber = String(ticket.ticket_number ?? ticket.id)
    const { html, text } = await renderThrmlEmailPair({
      preview: `New reply on ${ticketNumber}`,
      kicker: "Internal",
      title: `New reply on ${ticketNumber}${reopened ? " (reopened)" : ""}`,
      paragraphs: [`${ticket.name ?? "The user"} (${ticket.email ?? "no email"}) wrote:`, body],
      cta: { label: "Open disputes dashboard", href: `${APP_URL}/admin/inbox/disputes` },
    })
    await sendEmail({
      from: resolveResendFrom(),
      to: supportRecipient,
      subject: `Re: ${ticketNumber}: ${ticket.subject ?? "Support"}`,
      html,
      text,
      replyTo: typeof ticket.email === "string" ? ticket.email : null,
    }).catch((err) => console.error("[support-reply] internal email failed", err))
  }

  return NextResponse.json({ ok: true, reopened })
}
