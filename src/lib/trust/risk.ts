/**
 * Trust & safety flags. A flag only puts someone on the admin review list; it never bans
 * anyone. The rules are built to avoid acting on one person's word:
 * - Open reports from a single reporter don't flag anyone. It takes two different reporters,
 *   or reports an admin has upheld.
 * - Dismissed reports don't count.
 * - After an admin reviews someone and marks them OK, only evidence newer than that review
 *   flags them again.
 */

export const FLAG_WINDOW_DAYS = 180

export type ReportKind =
  | "extra_guests"
  | "over_capacity"
  | "overstay"
  | "damage"
  | "no_show"
  | "rule_violation"
  | "unsafe_behavior"
  | "other"

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  extra_guests: "More people than booked",
  over_capacity: "More people than the sauna holds",
  overstay: "Stayed past the booked time",
  damage: "Damage to equipment or property",
  no_show: "Didn't show up",
  rule_violation: "Broke house rules",
  unsafe_behavior: "Unsafe or disrespectful behavior",
  other: "Something else",
}

/** Upheld once, these alone put someone on the review list. */
export const SERIOUS_KINDS: ReadonlySet<ReportKind> = new Set(["damage", "unsafe_behavior", "over_capacity"])

export type RiskReport = {
  reporter_id: string
  kind: ReportKind
  status: "open" | "upheld" | "dismissed"
  created_at: string
}

export type RiskInput = {
  reports: RiskReport[]
  /** Ratings hosts gave this person as a guest (1–5). */
  guestRatings: Array<{ rating: number; created_at: string }>
  /** Ratings guests gave this person's listings (1–5). */
  hostRatings: Array<{ rating: number; created_at: string }>
  /** Bookings this person cancelled as host within 48h of the session. */
  lateHostCancellations: Array<{ created_at: string }>
  /** Disputes on this person's bookings as host that ended in a refund (access, not as described, no-show). */
  hostFaultRefunds: Array<{ created_at: string }>
  /** Content reports (messages, profile, listing) against this person, excluding dismissed. */
  contentReports: Array<{ reporter_id: string; created_at: string }>
  trustReviewedAt: string | null
  now?: Date
}

export type RiskSummary = {
  flagged: boolean
  reasons: string[]
  strikes: number
  openReports: number
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
}

export function assessRisk(input: RiskInput): RiskSummary {
  const now = input.now ?? new Date()
  const windowStart = now.getTime() - FLAG_WINDOW_DAYS * 24 * 60 * 60 * 1000
  const reviewedAt = input.trustReviewedAt ? new Date(input.trustReviewedAt).getTime() : 0
  const since = Math.max(windowStart, reviewedAt)
  const recent = <T extends { created_at: string }>(rows: T[]) =>
    rows.filter((row) => new Date(row.created_at).getTime() > since)

  const reasons: string[] = []
  const reports = recent(input.reports).filter((r) => r.status !== "dismissed")
  const upheld = reports.filter((r) => r.status === "upheld")
  const open = reports.filter((r) => r.status === "open")

  if (upheld.length >= 2) reasons.push(`${upheld.length} upheld reports (strikes)`)
  const seriousUpheld = upheld.filter((r) => SERIOUS_KINDS.has(r.kind))
  if (upheld.length < 2 && seriousUpheld.length >= 1) {
    reasons.push(`Upheld serious report: ${REPORT_KIND_LABELS[seriousUpheld[0].kind]}`)
  }

  const reporters = new Set([
    ...reports.map((r) => r.reporter_id),
    ...recent(input.contentReports).map((r) => r.reporter_id),
  ])
  const reportCount = reports.length + recent(input.contentReports).length
  if (reporters.size >= 2 && reportCount >= 2) {
    reasons.push(`${reportCount} reports from ${reporters.size} different people`)
  }

  const guestRatings = recent(input.guestRatings).map((r) => r.rating)
  const guestAvg = average(guestRatings)
  if (guestAvg !== null && guestRatings.length >= 2 && guestAvg < 3) {
    reasons.push(`Guest rating ${guestAvg.toFixed(1)} across ${guestRatings.length} host reviews`)
  }

  const hostRatings = recent(input.hostRatings).map((r) => r.rating)
  const hostAvg = average(hostRatings)
  if (hostAvg !== null && hostRatings.length >= 2 && hostAvg < 3) {
    reasons.push(`Listing rating ${hostAvg.toFixed(1)} across ${hostRatings.length} guest reviews`)
  }

  const lateCancels = recent(input.lateHostCancellations).length
  if (lateCancels >= 2) reasons.push(`${lateCancels} late cancellations as host`)

  const faultRefunds = recent(input.hostFaultRefunds).length
  if (faultRefunds >= 2) reasons.push(`${faultRefunds} refunds for host-side problems (access, not as described, no-show)`)

  return {
    flagged: reasons.length > 0,
    reasons,
    strikes: upheld.length,
    openReports: open.length,
  }
}
