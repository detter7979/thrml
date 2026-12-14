import { redirect } from "next/navigation"

import { parseAttachments, signSupportAttachments } from "@/lib/support-attachments"
import { syncTicketEmailReplies } from "@/lib/support-attachments/email-sync"
import { friendlyTicketStatus } from "@/lib/support-attachments/thread"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

import { SupportTicketsClient, type TicketView } from "./support-tickets-client"

export const metadata = { title: "Help requests | thrml", robots: { index: false, follow: false } }

export default async function DashboardSupportPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/login?next=/dashboard/support")

  const admin = createAdminClient()
  const { data: tickets } = await admin
    .from("support_requests")
    .select("id, ticket_number, subject, message, status, created_at, booking_id, attachments")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50)

  const ticketIds = (tickets ?? []).map((t) => t.id as string)
  // Pull in replies sent by email (throttled; never blocks the page for long).
  if (ticketIds.length) await withTimeout(syncTicketEmailReplies(admin), 4000)
  const { data: messages } = ticketIds.length
    ? await admin
        .from("support_ticket_messages")
        .select("id, ticket_id, author, channel, body, attachments, created_at")
        .in("ticket_id", ticketIds)
        .order("created_at", { ascending: true })
    : { data: [] }

  const views: TicketView[] = await Promise.all(
    (tickets ?? []).map(async (t) => {
      const status = friendlyTicketStatus(t.status as string | null)
      const thread = (messages ?? []).filter((m) => m.ticket_id === t.id)
      return {
        id: t.id as string,
        ticketNumber: (t.ticket_number as string | null) ?? "Ticket",
        topic: (t.subject as string | null) ?? "Other",
        statusLabel: status.label,
        statusTone: status.tone,
        createdAt: t.created_at as string,
        message: (t.message as string | null) ?? "",
        attachments: await signSupportAttachments(admin, parseAttachments(t.attachments)),
        thread: await Promise.all(
          thread.map(async (m) => ({
            id: m.id as string,
            author: m.author as "user" | "thrml",
            channel: m.channel as "web" | "email",
            body: m.body as string,
            createdAt: m.created_at as string,
            attachments: await signSupportAttachments(admin, parseAttachments(m.attachments)),
          }))
        ),
      }
    })
  )

  return <SupportTicketsClient tickets={views} />
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}
