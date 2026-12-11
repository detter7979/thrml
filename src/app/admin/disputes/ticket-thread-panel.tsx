"use client"

import { useCallback, useEffect, useState } from "react"

type Attachment = { path: string; name: string; url: string | null }
type ThreadMessage = {
  id: string
  author: "user" | "thrml"
  channel: "web" | "email"
  body: string
  created_at: string
  attachments: Attachment[]
}
type Detail = {
  attachments: Attachment[]
  refund_hold_until: string | null
  has_email: boolean
  thread: ThreadMessage[]
}

function when(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })
}

function Links({ items }: { items: Attachment[] }) {
  if (!items.length) return null
  return (
    <ul className="mt-1 flex flex-wrap gap-2">
      {items.map((a) =>
        a.url ? (
          <li key={a.path}>
            <a href={a.url} target="_blank" rel="noreferrer" className="text-xs text-[#9A4A33] underline">
              {a.name}
            </a>
          </li>
        ) : null
      )}
    </ul>
  )
}

/** Attachments, safety hold, thread and a reply box for an expanded ticket row. */
export function TicketThreadPanel({ ticketId }: { ticketId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null)
  const [reply, setReply] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/support-tickets/${ticketId}`)
    if (res.ok) setDetail((await res.json()) as Detail)
  }, [ticketId])

  useEffect(() => {
    void load()
  }, [load])

  async function send() {
    if (reply.trim().length < 2) return
    setSending(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/support-tickets/${ticketId}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: reply.trim() }),
      })
      const payload = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(payload.error ?? "Reply failed")
        return
      }
      setReply("")
      await load()
    } finally {
      setSending(false)
    }
  }

  if (!detail) return <p className="mb-4 text-xs text-[#6E5B49]">Loading attachments and thread…</p>

  const holdEnds = detail.refund_hold_until ? new Date(detail.refund_hold_until) : null
  return (
    <div className="mb-4 space-y-4">
      {holdEnds ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          Safety hold: the full refund goes out automatically after {when(detail.refund_hold_until!)} unless you approve
          it sooner or reject it.
        </p>
      ) : null}
      {detail.attachments.length ? (
        <div>
          <p className="font-medium text-[#2A2118]">Attachments</p>
          <Links items={detail.attachments} />
        </div>
      ) : null}
      <div>
        <p className="font-medium text-[#2A2118]">Thread</p>
        {detail.thread.length === 0 ? (
          <p className="text-xs text-[#6E5B49]">No replies yet.</p>
        ) : (
          <ul className="mt-1 space-y-2">
            {detail.thread.map((m) => (
              <li key={m.id} className={m.author === "thrml" ? "pl-6" : ""}>
                <p className="text-xs text-[#6E5B49]">
                  {m.author === "thrml" ? "thrml" : "User"} · {when(m.created_at)} · {m.channel}
                </p>
                <p className="whitespace-pre-wrap text-[#4A3C30]">{m.body}</p>
                <Links items={m.attachments} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {detail.has_email ? (
        <div>
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            placeholder="Reply to the user. It's emailed to them and saved in their Help requests."
            className="w-full rounded-lg border border-[#DCCDBA] bg-white px-3 py-2"
          />
          {error ? <p className="text-xs text-red-700">{error}</p> : null}
          <button
            type="button"
            disabled={sending || reply.trim().length < 2}
            onClick={() => void send()}
            className="mt-1 rounded-lg bg-[#2A2118] px-3 py-1.5 text-xs text-white disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send reply"}
          </button>
        </div>
      ) : null}
    </div>
  )
}
