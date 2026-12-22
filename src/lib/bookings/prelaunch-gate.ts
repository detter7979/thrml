import { guestBookingsOpen } from "@/lib/host/host-funnel"
import { guestLaunchLabel, isGuestPreLaunch } from "@/lib/launch-config"

function usingLiveStripe(): boolean {
  return /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY?.trim() ?? "")
}

/** Accounts allowed to book before launch. Comma-separated emails in PRELAUNCH_BOOKING_EMAILS. */
function prelaunchTesters(): Set<string> {
  return new Set(
    (process.env.PRELAUNCH_BOOKING_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  )
}

/**
 * Listings are public before launch day, so with live Stripe keys a stranger could pay for a
 * session on a test listing. Until bookings open, only the accounts in PRELAUNCH_BOOKING_EMAILS
 * can check out. Test mode is never blocked, since no real money moves.
 *
 * Bookings open on the guest launch date, or earlier with GUEST_BOOKINGS_OPEN=true.
 * Returns a message to show the guest, or null when they can book.
 */
export function prelaunchBookingBlock(email: string | null | undefined, now: Date = new Date()): string | null {
  if (!usingLiveStripe() || guestBookingsOpen() || !isGuestPreLaunch(now)) return null
  if (email && prelaunchTesters().has(email.trim().toLowerCase())) return null
  return `Bookings open ${guestLaunchLabel()}. Save this sauna with the heart and it'll be easy to find then.`
}
