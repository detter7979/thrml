"use client"

import { useState } from "react"
import { CalendarClock } from "lucide-react"

import { Button } from "@/components/ui/button"

type PendingReschedule = {
  session_date: string
  start_time: string
  end_time: string
  reason?: string | null
  expires_at: string
}

function formatSlot(sessionDate: string, startTime: string, endTime: string) {
  const date = new Date(`${sessionDate}T12:00:00`)
  const day = Number.isNaN(date.getTime())
    ? sessionDate
    : date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const time = (value: string) => {
    const parsed = new Date(`${sessionDate}T${value.slice(0, 5)}:00`)
    return Number.isNaN(parsed.getTime())
      ? value.slice(0, 5)
      : parsed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  }
  return `${day} · ${time(startTime)}–${time(endTime)}`
}

function formatDeadline(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

/**
 * A guest's pending reschedule request. Hosts approve or decline it; guests see that it's waiting
 * and can withdraw it.
 */
export function RescheduleRequestBanner({
  bookingId,
  request,
  viewer,
  guestName,
  onChanged,
}: {
  bookingId: string
  request: PendingReschedule
  viewer: "host" | "guest"
  guestName?: string | null
  onChanged?: () => void | Promise<void>
}) {
  const [busy, setBusy] = useState<"approve" | "decline" | "withdraw" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const deadline = formatDeadline(request.expires_at)
  const proposed = formatSlot(request.session_date, request.start_time, request.end_time)

  async function act(action: "approve" | "decline" | "withdraw") {
    setBusy(action)
    setError(null)
    try {
      const response = await fetch(`/api/bookings/${bookingId}/reschedule-request`, {
        method: action === "withdraw" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: action === "withdraw" ? undefined : JSON.stringify({ action }),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) throw new Error(payload?.error ?? "Something went wrong. Please try again.")
      await onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  const firstName = (guestName ?? "").trim().split(/\s+/)[0] || "Your guest"

  return (
    <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <div className="flex items-start gap-2">
        <CalendarClock className="mt-0.5 size-4 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium text-[#1A1410]">
            {viewer === "host" ? `${firstName} asked to move to ${proposed}` : `New time requested: ${proposed}`}
          </p>
          <p className="text-xs leading-relaxed text-[#6D5E51]">
            {viewer === "host"
              ? `The new time is held for you. If you don't answer${deadline ? ` by ${deadline}` : ""}, the request lapses and the booking keeps its current time.`
              : `Waiting for your host. Your booking keeps its current time until they approve${deadline ? ` (by ${deadline})` : ""}.`}
          </p>
          {viewer === "host" && request.reason ? (
            <p className="text-xs italic text-[#6D5E51]">&ldquo;{request.reason}&rdquo;</p>
          ) : null}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2 pt-1">
            {viewer === "host" ? (
              <>
                <Button size="sm" className="btn-primary h-8" disabled={busy !== null} onClick={() => act("approve")}>
                  {busy === "approve" ? "Approving..." : "Approve new time"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 border-[#E2D8CC] bg-white"
                  disabled={busy !== null}
                  onClick={() => act("decline")}
                >
                  {busy === "decline" ? "Declining..." : "Keep current time"}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-8 border-[#E2D8CC] bg-white"
                disabled={busy !== null}
                onClick={() => act("withdraw")}
              >
                {busy === "withdraw" ? "Withdrawing..." : "Withdraw request"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
