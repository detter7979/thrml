import { NextResponse } from "next/server"

import { requireAdminApi } from "@/lib/admin-guard"
import { parseAttachments, signSupportAttachments } from "@/lib/support-attachments"

/** Attachments (signed for an hour), thread and hold for one ticket, for the disputes dashboard. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, admin } = await requireAdminApi()
  if (error || !admin) return error

  const { id } = await params
  const { data: ticket } = await admin
    .from("support_requests")
    .select("id, attachments, refund_hold_until, email")
    .eq("id", id)
    .maybeSingle()
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 })

  const { data: messages } = await admin
    .from("support_ticket_messages")
    .select("id, author, channel, body, attachments, created_at")
    .eq("ticket_id", id)
    .order("created_at", { ascending: true })

  return NextResponse.json({
    attachments: await signSupportAttachments(admin, parseAttachments(ticket.attachments)),
    refund_hold_until: ticket.refund_hold_until ?? null,
    has_email: typeof ticket.email === "string" && ticket.email.length > 0,
    thread: await Promise.all(
      (messages ?? []).map(async (m) => ({
        ...m,
        attachments: await signSupportAttachments(admin, parseAttachments(m.attachments)),
      }))
    ),
  })
}
