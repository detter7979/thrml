import { sessionInstant } from "@/lib/session-time"

/** Choices a host can pick for how far ahead guests must book. */
export const MIN_NOTICE_OPTIONS = [2, 4, 12, 24, 48] as const
export type MinNoticeHours = (typeof MIN_NOTICE_OPTIONS)[number]

/** New listings start here: enough time to heat a sauna and get it ready. */
export const DEFAULT_MIN_NOTICE_HOURS: MinNoticeHours = 4
/** No listing can take a booking with less notice than this. */
export const PLATFORM_MIN_NOTICE_HOURS = 2
/** A request-to-book host must answer at least this long before the session starts. */
export const REQUEST_ANSWER_BUFFER_MS = 60 * 60 * 1000
const REQUEST_ANSWER_WINDOW_MS = 24 * 60 * 60 * 1000

export function normalizeMinNoticeHours(value: unknown): MinNoticeHours {
  const parsed = Number(value)
  return (MIN_NOTICE_OPTIONS as readonly number[]).includes(parsed)
    ? (parsed as MinNoticeHours)
    : DEFAULT_MIN_NOTICE_HOURS
}

/** The notice that actually applies: the host's setting, never below the platform floor. */
export function effectiveMinNoticeHours(value: unknown) {
  return Math.max(PLATFORM_MIN_NOTICE_HOURS, normalizeMinNoticeHours(value))
}

export function minNoticeLabel(hours: number) {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24
    return days === 1 ? "24 hours" : `${days} days`
  }
  return `${hours} hours`
}

/** Earliest instant a session may start if booked now. */
export function earliestBookableStart(minNoticeHours: unknown, now: Date = new Date()) {
  return new Date(now.getTime() + effectiveMinNoticeHours(minNoticeHours) * 60 * 60 * 1000)
}

/**
 * Whether a slot (stored Seattle date + wall-clock start) is far enough ahead to book.
 * Null start (bad input) counts as not bookable.
 */
export function meetsMinNotice(params: {
  sessionDate: string
  startTime: string
  minNoticeHours: unknown
  now?: Date
}) {
  const start = sessionInstant(params.sessionDate, params.startTime)
  if (!start) return false
  return start.getTime() >= earliestBookableStart(params.minNoticeHours, params.now).getTime()
}

/**
 * When a request-to-book host must answer by: 24 hours from now, or an hour before the session,
 * whichever is sooner, so a request never sits unanswered until the session has started.
 */
export function requestConfirmationDeadline(sessionStart: Date | null, now: Date = new Date()) {
  const window = now.getTime() + REQUEST_ANSWER_WINDOW_MS
  if (!sessionStart) return new Date(window)
  return new Date(Math.min(window, sessionStart.getTime() - REQUEST_ANSWER_BUFFER_MS))
}
