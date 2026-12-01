import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * One conversation per guest and host. Every booking between the two (and any question asked
 * before booking) shares it; `conversations.booking_id` / `listing_id` only say which booking the
 * thread header shows, and each automated message carries its own `messages.booking_id`.
 */

type Pair = { guestId: string; hostId: string }

const ACTIVE_STATUSES = ["pending_host", "pending", "confirmed"]

export async function findConversationForPair(admin: SupabaseClient, pair: Pair) {
  const { data } = await admin
    .from("conversations")
    .select("id, booking_id, listing_id")
    .eq("guest_id", pair.guestId)
    .eq("host_id", pair.hostId)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(1)
  return (data?.[0] as { id: string; booking_id: string | null; listing_id: string | null } | undefined) ?? null
}

/**
 * Point the thread header at the booking that matters now: the next upcoming active booking
 * between the two, or failing that the most recent one.
 */
export async function refreshConversationContext(admin: SupabaseClient, conversationId: string, pair: Pair) {
  const today = new Date().toISOString().slice(0, 10)
  const { data: upcoming } = await admin
    .from("bookings")
    .select("id, listing_id")
    .eq("guest_id", pair.guestId)
    .eq("host_id", pair.hostId)
    .in("status", ACTIVE_STATUSES)
    .gte("session_date", today)
    .order("session_date", { ascending: true })
    .limit(1)
  let context = upcoming?.[0] as { id: string; listing_id: string } | undefined
  if (!context) {
    const { data: latest } = await admin
      .from("bookings")
      .select("id, listing_id")
      .eq("guest_id", pair.guestId)
      .eq("host_id", pair.hostId)
      .order("session_date", { ascending: false })
      .limit(1)
    context = latest?.[0] as { id: string; listing_id: string } | undefined
  }
  if (!context) return
  await admin
    .from("conversations")
    .update({ booking_id: context.id, listing_id: context.listing_id })
    .eq("id", conversationId)
}

/** The guest–host conversation, created on first use. Safe to call concurrently. */
export async function getOrCreateConversation(
  admin: SupabaseClient,
  params: Pair & { listingId: string | null; bookingId?: string | null }
): Promise<string> {
  const pair = { guestId: params.guestId, hostId: params.hostId }
  const existing = await findConversationForPair(admin, pair)
  if (existing) {
    if (params.bookingId && existing.booking_id !== params.bookingId) {
      await refreshConversationContext(admin, existing.id, pair)
    }
    return existing.id
  }

  const { data, error } = await admin
    .from("conversations")
    .insert({
      guest_id: params.guestId,
      host_id: params.hostId,
      listing_id: params.listingId,
      booking_id: params.bookingId ?? null,
      last_message_at: new Date().toISOString(),
    })
    .select("id")
    .single()

  if (error) {
    // Lost a race with another request creating the same pair's thread.
    if (error.code === "23505") {
      const raced = await findConversationForPair(admin, pair)
      if (raced) return raced.id
    }
    throw new Error(error.message)
  }
  return data.id as string
}

/** The conversation a booking's messages go to, without creating one. */
export async function conversationIdForBooking(admin: SupabaseClient, bookingId: string): Promise<string | null> {
  const { data: booking } = await admin
    .from("bookings")
    .select("guest_id, host_id")
    .eq("id", bookingId)
    .maybeSingle()
  if (!booking?.guest_id || !booking?.host_id) return null
  const conversation = await findConversationForPair(admin, {
    guestId: booking.guest_id as string,
    hostId: booking.host_id as string,
  })
  return conversation?.id ?? null
}
