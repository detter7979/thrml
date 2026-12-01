"use client"

import { useEffect, useState } from "react"

import {
  ConversationListSkeleton,
  MessageThreadSkeleton,
} from "@/components/dashboard/dashboard-loading-skeletons"
import { ConversationList, type ConversationItem } from "@/components/messaging/ConversationList"
import { MessageThread } from "@/components/messaging/MessageThread"
import { createClient } from "@/lib/supabase/client"

export function MessagesInboxClient({
  currentUserId,
  activeConversationId,
  canManageTemplates,
}: {
  currentUserId: string
  activeConversationId: string | null
  canManageTemplates: boolean
}) {
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [loading, setLoading] = useState(true)

  async function loadConversations() {
    setLoading(true)
    try {
      const response = await fetch("/api/conversations")
      if (!response.ok) return
      const payload = (await response.json()) as { conversations: ConversationItem[] }
      // Hide threads with no messages yet (e.g. a booking whose automated message failed to send),
      // except the one open right now, which may be a new thread the person is about to write in.
      setConversations(
        (payload.conversations ?? []).filter(
          (conversation) => Boolean(conversation.last_message) || conversation.id === activeConversationId
        )
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadConversations()
  }, [])

  useEffect(() => {
    if (activeConversationId) {
      void loadConversations()
    }
  }, [activeConversationId])

  useEffect(() => {
    const supabase = createClient()
    let messagesChannel: ReturnType<typeof supabase.channel> | null = null
    let conversationsChannel: ReturnType<typeof supabase.channel> | null = null

    try {
      messagesChannel = supabase
        .channel(`dashboard-messages-${currentUserId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
          void loadConversations()
        })
      messagesChannel.subscribe()

      conversationsChannel = supabase
        .channel(`dashboard-conversations-${currentUserId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
          void loadConversations()
        })
      conversationsChannel.subscribe()
    } catch (error) {
      console.warn("Realtime unavailable for inbox, continuing without live updates.", error)
    }

    return () => {
      if (messagesChannel) supabase.removeChannel(messagesChannel)
      if (conversationsChannel) supabase.removeChannel(conversationsChannel)
    }
  }, [currentUserId])

  const selectedId = activeConversationId ?? conversations[0]?.id ?? null

  async function handleOpenConversation(conversationId: string, unreadCount: number) {
    if (unreadCount <= 0) return

    setConversations((prev) =>
      prev.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              unread_count: 0,
            }
          : conversation
      )
    )

    const response = await fetch(`/api/messages/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_read" }),
    })

    if (response.ok) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("dashboard:messages-unread-decrement", {
            detail: { amount: unreadCount },
          })
        )
      }
      await loadConversations()
      return
    }

    await loadConversations()
  }

  if (loading && conversations.length === 0) {
    return (
      <div className="grid min-h-[calc(100dvh-80px-4.25rem)] grid-cols-1 md:h-dvh md:min-h-0 lg:grid-cols-[minmax(280px,320px)_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
        <ConversationListSkeleton />
        <div className="hidden bg-[#F7F3EE] lg:block">
          <MessageThreadSkeleton />
        </div>
      </div>
    )
  }

  const threadOpen = Boolean(activeConversationId)

  return (
    <div className="grid min-h-[calc(100dvh-4.5rem-4.25rem-env(safe-area-inset-bottom))] grid-cols-1 md:h-dvh md:min-h-0 lg:grid-cols-[minmax(280px,320px)_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
      <div className={threadOpen ? "hidden min-w-0 lg:block lg:h-full lg:min-h-0" : "min-w-0 md:h-full md:min-h-0"}>
        <ConversationList
          conversations={conversations}
          activeConversationId={selectedId}
          showTemplatesLink={canManageTemplates}
          onOpenConversation={handleOpenConversation}
        />
      </div>
      <div className={threadOpen ? "min-w-0 bg-[#F7F3EE] md:h-full md:min-h-0" : "hidden min-w-0 bg-[#F7F3EE] lg:block lg:h-full lg:min-h-0"}>
        {loading && selectedId ? (
          <MessageThreadSkeleton />
        ) : selectedId ? (
          <MessageThread
            conversationId={selectedId}
            currentUserId={currentUserId}
            canManageTemplates={canManageTemplates}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="font-serif text-2xl text-[#1A1410]">
              {conversations.length ? "Pick a conversation" : "No messages yet"}
            </p>
            <p className="max-w-sm text-sm text-[#7A6A5D]">
              {conversations.length
                ? "Choose one on the left to read and reply."
                : "When a guest asks about your sauna or books a session, the conversation shows up here."}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
