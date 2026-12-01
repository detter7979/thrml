import { sendThrmlLayoutEmail, THRML_APP_URL } from "@/lib/emails/transactional-send"
import { sendPushToUser } from "@/lib/push/send"
import { createAdminClient } from "@/lib/supabase/admin"

const MAX_PREVIEW_CHARS = 600

function firstName(fullName: string | null | undefined, fallback: string) {
  return (fullName ?? "").trim().split(/\s+/)[0] || fallback
}

function preview(body: string, max: number) {
  const clean = body.trim()
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
}

/**
 * Tells the other person in a conversation that a message arrived: a phone notification every
 * time, and an email for the first unread message in a run. If they still have an earlier unread
 * message from the same sender in this thread, they've already been emailed about it, so a quick
 * back-and-forth doesn't send one email per line. Both respect the `new_message` preference.
 * Never throws: a failed notification must not fail sending the message.
 */
export async function notifyNewMessage(args: {
  conversationId: string
  messageId?: string | null
  senderId: string
  recipientId: string
  body: string
}) {
  try {
    const admin = createAdminClient()
    const conversationUrl = `${THRML_APP_URL}/dashboard/messages/${args.conversationId}`

    const [{ data: sender }, { data: conversation }] = await Promise.all([
      admin.from("profiles").select("full_name").eq("id", args.senderId).maybeSingle(),
      admin
        .from("conversations")
        .select("id, host_id, listings(title)")
        .eq("id", args.conversationId)
        .maybeSingle(),
    ])
    const senderFirstName = firstName(sender?.full_name as string | null, "Someone")
    const listingRel = (conversation as { listings?: { title?: string | null } | { title?: string | null }[] | null } | null)
      ?.listings
    const listingTitle = (Array.isArray(listingRel) ? listingRel[0]?.title : listingRel?.title) ?? null
    const senderIsHost = conversation?.host_id === args.senderId

    await sendPushToUser(args.recipientId, {
      title: `New message from ${senderFirstName}`,
      body: preview(args.body, 140),
      url: `/dashboard/messages/${args.conversationId}`,
      threadId: args.conversationId,
      preferenceKey: "new_message",
    })

    let earlierUnread = admin
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", args.conversationId)
      .eq("sender_id", args.senderId)
      .is("read_at", null)
    if (args.messageId) earlierUnread = earlierUnread.neq("id", args.messageId)
    const { count } = await earlierUnread
    if ((count ?? 0) > 0) return { emailed: false, reason: "already_notified" as const }

    const { data: recipientAuth } = await admin.auth.admin.getUserById(args.recipientId)
    const to = recipientAuth.user?.email
    if (!to) return { emailed: false, reason: "no_email" as const }

    const about = listingTitle ? ` about ${listingTitle}` : ""
    await sendThrmlLayoutEmail({
      to,
      subject: `New message from ${senderFirstName}${listingTitle ? `: ${listingTitle}` : ""}`,
      userId: args.recipientId,
      preferenceKey: "new_message",
      layout: {
        preview: `${senderFirstName} sent you a message${about}`,
        kicker: "Inbox",
        title: `${senderFirstName} sent you a message.`,
        note: {
          label: senderIsHost ? `${senderFirstName}, your host` : senderFirstName,
          body: preview(args.body, MAX_PREVIEW_CHARS),
        },
        cta: { label: "Reply in thrml", href: conversationUrl },
        footnote:
          "Replies to this email don't reach them. Keep the conversation in your thrml inbox so details stay with the booking.",
      },
    })
    return { emailed: true as const }
  } catch (error) {
    console.error("[messages] new message notification failed", {
      conversationId: args.conversationId,
      error: error instanceof Error ? error.message : error,
    })
    return { emailed: false, reason: "error" as const }
  }
}
