import type { createAdminClient } from "@/lib/supabase/admin"
import { getZohoMessageText, getZohoSession, searchZohoMessages, zohoMessageTime, type ZohoMessage } from "@/lib/zoho/mail"

import { stripQuotedReply, TICKET_NUMBER_PATTERN } from "./thread"

type AdminClient = ReturnType<typeof createAdminClient>

/** How far back to look for ticket emails. */
const LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000
/** Page loads share one sync at most this often. */
const THROTTLE_MS = 30 * 1000
const THROTTLE_KEY = "zoho_ticket_sync_at"

/** Addresses the app itself sends from. Copies of those emails are never thread messages. */
const SYSTEM_SENDERS = ["notifications@usethrml.com", "noreply@usethrml.com", "no-reply@usethrml.com"]
/** Our own mailbox: a reply sent from here (in Zoho) is a reply from thrml support. */
const SUPPORT_DOMAIN = "@usethrml.com"

export type TicketEmailSyncResult = {
  ok: boolean
  skipped?: "throttled" | "not_configured"
  found: number
  added: number
  error?: string
}

function cleanAddress(address: string | undefined): string {
  const raw = (address ?? "").trim().toLowerCase()
  const angle = raw.match(/<([^>]+)>/)
  return (angle ? angle[1] : raw).trim()
}

/** name+tag@x.com and name@x.com are the same inbox (replies often come from the base address). */
function baseAddress(address: string): string {
  return address.replace(/\+[^@]*@/, "@")
}

async function throttled(admin: AdminClient): Promise<boolean> {
  const { data } = await admin.from("platform_settings").select("value").eq("key", THROTTLE_KEY).maybeSingle()
  const last = Number(String(data?.value ?? "0").replace(/"/g, ""))
  if (Number.isFinite(last) && Date.now() - last < THROTTLE_MS) return true
  await admin.from("platform_settings").upsert({ key: THROTTLE_KEY, value: String(Date.now()) }, { onConflict: "key" })
  return false
}

/**
 * Pulls emailed replies to support tickets out of the hello@ mailbox and adds them to each
 * ticket's thread, so the user's Help requests page and the admin view show the whole
 * conversation. Covers:
 * - the user replying to one of our ticket emails (their address must match the ticket), and
 * - support replying straight from Zoho instead of the admin dashboard (shown as from thrml).
 * Read or unread doesn't matter, and each email is added once (keyed by its Zoho message id).
 * Never throws.
 */
export async function syncTicketEmailReplies(
  admin: AdminClient,
  opts: { force?: boolean } = {}
): Promise<TicketEmailSyncResult> {
  try {
    if (!opts.force && (await throttled(admin))) return { ok: true, skipped: "throttled", found: 0, added: 0 }

    const session = await getZohoSession(admin)
    if (!session) return { ok: false, skipped: "not_configured", found: 0, added: 0 }

    const sinceMs = Date.now() - LOOKBACK_MS
    const messages = await searchZohoMessages(session, "subject:TRM", { sinceMs, limit: 200 })
    const ticketMail = messages.filter((m) => TICKET_NUMBER_PATTERN.test(m.subject ?? ""))
    if (ticketMail.length === 0) return { ok: true, found: 0, added: 0 }

    const externalIds = ticketMail.map((m) => `zoho:${m.messageId}`)
    const { data: existing } = await admin
      .from("support_ticket_messages")
      .select("external_id")
      .in("external_id", externalIds)
    const seen = new Set((existing ?? []).map((row) => row.external_id as string))

    const numbers = [...new Set(ticketMail.map((m) => (m.subject.match(TICKET_NUMBER_PATTERN)?.[0] ?? "").toUpperCase()))]
    const { data: tickets } = await admin
      .from("support_requests")
      .select("id, ticket_number, email, user_id, status")
      .in("ticket_number", numbers)
    const byNumber = new Map((tickets ?? []).map((t) => [String(t.ticket_number).toUpperCase(), t]))

    let added = 0
    // Oldest first, so the thread keeps its order.
    const ordered = [...ticketMail].sort((a, b) => zohoMessageTime(a) - zohoMessageTime(b))
    for (const msg of ordered) {
      const externalId = `zoho:${msg.messageId}`
      if (seen.has(externalId)) continue
      const ticket = byNumber.get((msg.subject.match(TICKET_NUMBER_PATTERN)?.[0] ?? "").toUpperCase())
      if (!ticket) continue

      const author = await authorFor(admin, msg, ticket)
      if (!author) continue

      const text = stripQuotedReply(await getZohoMessageText(session, msg.folderId, msg.messageId))
      if (!text) continue

      const receivedMs = zohoMessageTime(msg)
      const { error } = await admin.from("support_ticket_messages").insert({
        ticket_id: ticket.id,
        author,
        channel: "email",
        body: text.slice(0, 5000),
        attachments: [],
        external_id: externalId,
        ...(receivedMs > 0 ? { created_at: new Date(receivedMs).toISOString() } : {}),
      })
      if (error) {
        // A parallel sync may have added it first (unique external_id); anything else is logged.
        if (!/duplicate key/i.test(error.message)) {
          console.error("[ticket-email-sync] insert failed", { ticket: ticket.ticket_number, message: error.message })
        }
        continue
      }
      added++
      seen.add(externalId)

      // A user reply reopens a resolved ticket.
      if (author === "user" && ["agent_resolved", "resolved", "closed"].includes(String(ticket.status))) {
        await admin.from("support_requests").update({ status: "pending_human", resolved_at: null }).eq("id", ticket.id)
      }
    }

    return { ok: true, found: ticketMail.length, added }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error("[ticket-email-sync] failed", message)
    return { ok: false, found: 0, added: 0, error: message }
  }
}

/** "user" for the ticket owner, "thrml" for our own mailbox, null for anyone else. */
async function authorFor(
  admin: AdminClient,
  msg: ZohoMessage,
  ticket: { email?: string | null; user_id?: string | null }
): Promise<"user" | "thrml" | null> {
  const from = cleanAddress(msg.fromAddress)
  if (!from || SYSTEM_SENDERS.includes(from)) return null
  if (from.endsWith(SUPPORT_DOMAIN)) return "thrml"

  const owners = new Set<string>()
  if (ticket.email) owners.add(baseAddress(ticket.email.trim().toLowerCase()))
  if (ticket.user_id) {
    const { data } = await admin.auth.admin.getUserById(ticket.user_id)
    if (data?.user?.email) owners.add(baseAddress(data.user.email.toLowerCase()))
  }
  return owners.has(baseAddress(from)) ? "user" : null
}
