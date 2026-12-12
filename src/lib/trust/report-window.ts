import { MARKET_TIME_ZONE, sessionInstant } from "@/lib/session-time"
import type { ReportKind } from "@/lib/trust/risk"

// TEMP for QA (Dec 12, 2026): 14 days so the Dec 2 test booking can be reported. Set back to 7 after testing.
export const REPORT_WINDOW_DAYS_AFTER = 14
const NO_SHOW_GRACE_MINUTES = 15

/** When a host's report window closes: 7 days after the session ends. */
export function hostReportClosesAt(booking: {
  session_date: string | null
  start_time: string | null
  end_time: string | null
}): Date | null {
  const start = sessionInstant(booking.session_date, booking.start_time)
  const end = sessionInstant(booking.session_date, booking.end_time) ?? start
  return end ? new Date(end.getTime() + REPORT_WINDOW_DAYS_AFTER * 86_400_000) : null
}

/** Short label for the last day a host can report, e.g. "Dec 9". */
export function formatReportDeadline(closesAt: Date | null): string | null {
  if (!closesAt) return null
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: MARKET_TIME_ZONE }).format(closesAt)
}

/** Hosts can report from the session start (no-shows after 15 min) until 7 days after it ends. */
export function hostReportWindow(
  booking: { session_date: string | null; start_time: string | null; end_time: string | null },
  kind: ReportKind | null,
  now: Date = new Date()
): { open: boolean; reason?: string; expired?: boolean } {
  const start = sessionInstant(booking.session_date, booking.start_time)
  const end = sessionInstant(booking.session_date, booking.end_time) ?? start
  if (!start || !end) return { open: false, reason: "This booking has no session time." }
  const opensAt = start.getTime() + (kind === "no_show" ? NO_SHOW_GRACE_MINUTES * 60_000 : 0)
  if (now.getTime() < opensAt) {
    return {
      open: false,
      reason:
        kind === "no_show"
          ? "You can report a no-show 15 minutes after the session was due to start."
          : "You can report a problem once the session has started.",
    }
  }
  if (now.getTime() > end.getTime() + REPORT_WINDOW_DAYS_AFTER * 86_400_000) {
    return {
      open: false,
      expired: true,
      reason: "Reports can be made up to 7 days after the session. Contact support for anything older.",
    }
  }
  return { open: true }
}
