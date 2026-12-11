import type { createAdminClient } from "@/lib/supabase/admin"

import type { SupportAttachment } from "./index"

type AdminClient = ReturnType<typeof createAdminClient>

export type TicketMessageAuthor = "user" | "thrml"

/** Adds a message to a ticket's thread. Failures are logged, never thrown. */
export async function addTicketMessage(
  admin: AdminClient,
  params: {
    ticketId: string
    author: TicketMessageAuthor
    channel: "web" | "email"
    body: string
    attachments?: SupportAttachment[]
  }
): Promise<boolean> {
  const body = params.body.trim().slice(0, 5000)
  if (!body) return false
  const { error } = await admin.from("support_ticket_messages").insert({
    ticket_id: params.ticketId,
    author: params.author,
    channel: params.channel,
    body,
    attachments: params.attachments ?? [],
  })
  if (error) {
    console.error("[support-thread] insert failed", { ticketId: params.ticketId, message: error.message })
    return false
  }
  return true
}

/** Statuses as users see them. */
export function friendlyTicketStatus(status: string | null | undefined): { label: string; tone: "open" | "done" } {
  switch (status) {
    case "agent_resolved":
    case "resolved":
      return { label: "Resolved", tone: "done" }
    case "closed":
      return { label: "Closed", tone: "done" }
    case "pending_human":
    case "escalated":
    case "in_progress":
      return { label: "With our team", tone: "open" }
    default:
      return { label: "Received", tone: "open" }
  }
}

/** Ticket numbers in email subjects or bodies, e.g. TRM-2026-00008. */
export const TICKET_NUMBER_PATTERN = /TRM-\d{4}-\d{5}/i

/**
 * Keeps the new part of an emailed reply: drops quoted lines and everything from the
 * usual "On <date>, <name> wrote:" marker down.
 */
export function stripQuotedReply(body: string): string {
  // Bodies from the inbox arrive as one flattened line, so cut at the reply marker first.
  const inline = body.search(/\s(On\s.{5,200}?\swrote:|-{2,}\s*Original Message|From:\s.{3,120}?\sSent:)/i)
  if (inline > 0) body = body.slice(0, inline)
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  const kept: string[] = []
  for (const line of lines) {
    if (/^On .+wrote:\s*$/i.test(line.trim())) break
    if (/^-{2,}\s*Original Message/i.test(line.trim())) break
    if (/^From:\s/i.test(line.trim()) && kept.length > 0) break
    if (line.trim().startsWith(">")) continue
    kept.push(line)
  }
  return kept.join("\n").trim()
}
