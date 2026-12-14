import { NextResponse } from "next/server"

import { requireAdminApi } from "@/lib/admin-guard"
import { parseAttachments, signSupportAttachments } from "@/lib/support-attachments"
import { syncTicketEmailReplies } from "@/lib/support-attachments/email-sync"
import { getZohoSession, listZohoAccounts, probeZohoSearch, refreshZohoToken } from "@/lib/zoho/mail"

/** Attachments (signed for an hour), thread and hold for one ticket, for the disputes dashboard. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error, admin } = await requireAdminApi()
  if (error || !admin) return error

  const { id } = await params
  const { data: ticket } = await admin
    .from("support_requests")
    .select("id, attachments, refund_hold_until, email")
    .eq("id", id)
    .maybeSingle()
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 })

  if (new URL(req.url).searchParams.get("sync") === "probe") {
    try {
      const token = await refreshZohoToken(admin)
      const accounts = token ? await listZohoAccounts(token) : []
      const session = await getZohoSession(admin)
      return NextResponse.json({ accounts, session: Boolean(session), probe: session ? await probeZohoSearch(session) : [] })
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : String(err) })
    }
  }

  // Pull in replies sent by email first. ?sync=force skips the 30s throttle.
  const force = new URL(req.url).searchParams.get("sync") === "force"
  const emailSync = await syncTicketEmailReplies(admin, { force })

  const { data: messages } = await admin
    .from("support_ticket_messages")
    .select("id, author, channel, body, attachments, created_at")
    .eq("ticket_id", id)
    .order("created_at", { ascending: true })

  return NextResponse.json({
    attachments: await signSupportAttachments(admin, parseAttachments(ticket.attachments)),
    refund_hold_until: ticket.refund_hold_until ?? null,
    has_email: typeof ticket.email === "string" && ticket.email.length > 0,
    email_sync: emailSync,
    thread: await Promise.all(
      (messages ?? []).map(async (m) => ({
        ...m,
        attachments: await signSupportAttachments(admin, parseAttachments(m.attachments)),
      }))
    ),
  })
}
