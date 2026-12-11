import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { requireAdminApi } from "@/lib/admin-guard"
import { renderThrmlEmailPair } from "@/lib/emails/render-layout"
import { resolveResendFrom, sendEmail } from "@/lib/emails/send"
import { addTicketMessage } from "@/lib/support-attachments/thread"

const schema = z.object({ body: z.string().min(2).max(5000) })
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://usethrml.com"

/** The team replies to a ticket: the reply is emailed to the user and kept in the ticket thread. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, admin } = await requireAdminApi()
  if (error || !admin) return error

  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Write a reply first." }, { status: 400 })
  const body = parsed.data.body.trim()

  const { data: ticket } = await admin
    .from("support_requests")
    .select("id, ticket_number, subject, name, email, user_id")
    .eq("id", id)
    .maybeSingle()
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 })
  if (typeof ticket.email !== "string" || !ticket.email) {
    return NextResponse.json({ error: "This ticket has no email address to reply to." }, { status: 400 })
  }

  const ticketNumber = String(ticket.ticket_number ?? ticket.id)
  const firstName = String(ticket.name ?? "").trim().split(/\s+/)[0] || "there"
  const { html, text } = await renderThrmlEmailPair({
    preview: `A reply about ${ticketNumber}`,
    kicker: "Support",
    title: "A reply from thrml support",
    greeting: `Hi ${firstName},`,
    paragraphs: body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
    footnote: ticket.user_id
      ? `Reply to this email, or see the whole conversation under Help requests: ${APP_URL}/dashboard/support`
      : "Reply to this email to answer.",
  })

  const sent = await sendEmail({
    from: resolveResendFrom(),
    to: ticket.email,
    subject: `Re: ${ticketNumber}: ${ticket.subject ?? "Your support request"}`,
    html,
    text,
    replyTo: "thrml support <hello@usethrml.com>",
  })
  if (!sent.sent) return NextResponse.json({ error: sent.error ?? "Email failed to send" }, { status: 502 })

  await addTicketMessage(admin, { ticketId: ticket.id, author: "thrml", channel: "email", body })
  return NextResponse.json({ ok: true })
}
