import { listingCoverPhotoForEmail } from "@/lib/emails/listing-photo"
import { createAdminClient } from "@/lib/supabase/admin"

export type BookingConfirmationExtras = {
  /** Cover photo of the booked sauna, cropped for the email header. */
  photoUrl: string | null
  /** The host's welcome message (their automated booking-confirmed template), if one was sent. */
  hostNote: string | null
  conversationId: string | null
}

/**
 * What the guest confirmation email shows beyond the booking row: the sauna's photo and the
 * host's welcome message, so guests see that the host wrote to them and where replies live.
 * Never throws; a failed lookup just leaves the email in its plainer form.
 */
export async function loadBookingConfirmationExtras(
  bookingId: string,
  listingId?: string | null
): Promise<BookingConfirmationExtras> {
  const empty: BookingConfirmationExtras = { photoUrl: null, hostNote: null, conversationId: null }
  try {
    const admin = createAdminClient()
    let resolvedListingId = listingId ?? null
    if (!resolvedListingId) {
      const { data: booking } = await admin.from("bookings").select("listing_id").eq("id", bookingId).maybeSingle()
      resolvedListingId = (booking?.listing_id as string | null) ?? null
    }

    const [photoUrl, { data: conversation }] = await Promise.all([
      listingCoverPhotoForEmail(resolvedListingId),
      admin.from("conversations").select("id").eq("booking_id", bookingId).maybeSingle(),
    ])

    let hostNote: string | null = null
    const conversationId = (conversation?.id as string | undefined) ?? null
    if (conversationId) {
      const { data: message } = await admin
        .from("messages")
        .select("body")
        .eq("conversation_id", conversationId)
        .eq("message_type", "automated_booking_confirmed")
        .maybeSingle()
      const body = typeof message?.body === "string" ? message.body.trim() : ""
      hostNote = body || null
    }

    return { photoUrl, hostNote, conversationId }
  } catch (error) {
    console.error("[emails] booking confirmation extras failed", { bookingId, error })
    return empty
  }
}
