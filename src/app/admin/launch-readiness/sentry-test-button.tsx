"use client"

import { useState } from "react"

export function SentryTestButton({ configured }: { configured: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle")
  const [message, setMessage] = useState<string | null>(null)

  async function sendTest() {
    setState("sending")
    setMessage(null)
    try {
      const res = await fetch("/api/admin/monitoring/test", { method: "POST" })
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (res.ok && body.ok) {
        setState("sent")
        setMessage("Test error sent. The alert email should arrive within a few minutes.")
      } else {
        setState("error")
        setMessage(body.error ?? "Sentry didn't confirm delivery. Check the DSN in Vercel.")
      }
    } catch {
      setState("error")
      setMessage("Couldn't reach the server. Try again.")
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={sendTest}
        disabled={!configured || state === "sending"}
        className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {state === "sending" ? "Sending…" : "Send test error"}
      </button>
      {message ? (
        <span className={`text-sm ${state === "error" ? "text-rose-700" : "text-emerald-700"}`}>{message}</span>
      ) : null}
    </div>
  )
}
