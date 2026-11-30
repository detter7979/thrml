import { sessionInstant } from "@/lib/session-time"
import type { ReportKind } from "@/lib/trust/risk"

export const REPORT_WINDOW_DAYS_AFTER = 7
const NO_SHOW_GRACE_MINUTES = 15

/** Hosts can report from the session start (no-shows after 15 min) until 7 days after it ends. */
export function hostReportWindow(
  booking: { session_date: string | null; start_time: string | null; end_time: string | null },
  kind: ReportKind | null,
  now: Date = new Date()
): { open: boolean; reason?: string } {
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
    return { open: false, reason: "Reports can be made up to 7 days after the session. Contact support for anything older." }
  }
  return { open: true }
}
