import type { SupabaseClient } from "@supabase/supabase-js"

import { marketDateString } from "@/lib/session-time"

export const CLOSURE_GRACE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

/** Marks listings this closed account paused, so reopening brings back only those. */
export const CLOSURE_LISTING_REASON = "account_closing"

const OPEN_BOOKING_STATUSES = ["pending", "pending_host", "confirmed"]
const UNPAID_PAYOUT_STATUSES = ["pending", "failed", "held", "processing"]

export function closureEndsAt(requestedAt: string | Date): Date {
  return new Date(new Date(requestedAt).getTime() + CLOSURE_GRACE_DAYS * DAY_MS)
}

/**
 * Close an account: starts the 30-day window and takes the host's listings offline. Nothing is
 * erased until the window ends. Existing bookings stay as they are. Safe to call twice.
 */
export async function closeAccount(admin: SupabaseClient, userId: string) {
  const { data: profile, error: readError } = await admin
    .from("profiles")
    .select("full_name, deletion_requested_at, is_deleted")
    .eq("id", userId)
    .maybeSingle()
  if (readError) throw new Error(readError.message)
  if (!profile || profile.is_deleted) throw new Error("Account not found")

  const alreadyRequested = Boolean(profile.deletion_requested_at)
  const requestedAt = (profile.deletion_requested_at as string | null) ?? new Date().toISOString()
  if (!alreadyRequested) {
    const { error } = await admin.from("profiles").update({ deletion_requested_at: requestedAt }).eq("id", userId)
    if (error) throw new Error(error.message)
  }

  const { data: paused, error: listingError } = await admin
    .from("listings")
    .update({ is_active: false, deactivated_at: new Date().toISOString(), deactivated_reason: CLOSURE_LISTING_REASON })
    .eq("host_id", userId)
    .eq("is_active", true)
    .select("id")
  if (listingError) throw new Error(listingError.message)

  return {
    alreadyRequested,
    fullName: (profile.full_name as string | null) ?? null,
    endsAt: closureEndsAt(requestedAt),
    listingsPaused: paused?.length ?? 0,
  }
}

/**
 * Undo a closure during the window. Returns reopened: false when there is nothing to undo, which
 * includes accounts that were already erased.
 */
export async function reopenAccount(admin: SupabaseClient, userId: string) {
  const { data: profile, error } = await admin
    .from("profiles")
    .update({ deletion_requested_at: null })
    .eq("id", userId)
    .not("deletion_requested_at", "is", null)
    .select("full_name, is_banned")
    .maybeSingle()
  if (error) throw new Error(error.message)

  // Runs even when the window was already cleared, so a retry finishes a half-done reopen.
  // A banned host's listings stay offline and come back with the unban instead.
  const { data: current, error: currentError } = await admin
    .from("profiles")
    .select("is_banned, is_deleted")
    .eq("id", userId)
    .maybeSingle()
  if (currentError) throw new Error(currentError.message)
  if (!current || current.is_deleted) return { reopened: false, fullName: null, listingsRestored: 0 }

  const { data: restored, error: listingError } = await admin
    .from("listings")
    .update(
      current.is_banned
        ? { deactivated_reason: "host_banned" }
        : { is_active: true, deactivated_at: null, deactivated_reason: null }
    )
    .eq("host_id", userId)
    .eq("deactivated_reason", CLOSURE_LISTING_REASON)
    .eq("is_deleted", false)
    .select("id")
  if (listingError) throw new Error(listingError.message)

  return {
    reopened: Boolean(profile),
    fullName: (profile?.full_name as string | null) ?? null,
    listingsRestored: current.is_banned ? 0 : restored?.length ?? 0,
  }
}

/** Upcoming bookings as guest or host. */
export async function countUpcomingBookings(admin: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .or(`guest_id.eq.${userId},host_id.eq.${userId}`)
    .in("status", OPEN_BOOKING_STATUSES)
    .gte("session_date", marketDateString())
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** True while a booking is still ahead or a host is still owed money, so erasing has to wait. */
export async function hasOpenBusiness(admin: SupabaseClient, userId: string): Promise<boolean> {
  if ((await countUpcomingBookings(admin, userId)) > 0) return true
  const { count, error } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("host_id", userId)
    .in("status", ["confirmed", "completed"])
    .in("payout_status", UNPAID_PAYOUT_STATUSES)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}
