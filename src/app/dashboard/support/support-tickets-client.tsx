"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { ChevronDown, LifeBuoy, Loader2, Paperclip } from "lucide-react"

import { cn } from "@/lib/utils"
import { DASHBOARD_PAGE } from "@/components/dashboard/page-width"

type Attachment = { path: string; name: string; type: string; size: number; url: string | null }

export type TicketView = {
  id: string
  ticketNumber: string
  topic: string
  statusLabel: string
  statusTone: "open" | "done"
  createdAt: string
  message: string
  attachments: Attachment[]
  thread: Array<{
    id: string
    author: "user" | "thrml"
    channel: "web" | "email"
    body: string
    createdAt: string
    attachments: Attachment[]
  }>
}

function formatWhen(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(date)
}

function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  if (attachments.length === 0) return null
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {attachments.map((a) =>
        a.url ? (
          <li key={a.path}>
            <a
              href={a.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-[#E9DFD3] px-2.5 py-1 text-xs text-[#5E4E42] hover:border-[#C75B3A]"
            >
              <Paperclip className="size-3" aria-hidden />
              {a.name}
            </a>
          </li>
        ) : null
      )}
    </ul>
  )
}

function Bubble({
  author,
  body,
  when,
  attachments,
  viaEmail,
}: {
  author: "user" | "thrml"
  body: string
  when: string
  attachments: Attachment[]
  viaEmail?: boolean
}) {
  const mine = author === "user"
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-3 text-sm",
          mine ? "bg-[#F3EADD] text-[#2F241E]" : "border border-[#E9DFD3] bg-white text-[#2F241E]"
        )}
      >
        <p className="mb-1 text-[11px] text-[#7C6B5E]">
          {mine ? "You" : "thrml support"} · {when}
          {viaEmail ? " · by email" : ""}
        </p>
        <p className="whitespace-pre-wrap leading-relaxed">{body}</p>
        <AttachmentList attachments={attachments} />
      </div>
    </div>
  )
}

function TicketCard({ ticket, defaultOpen }: { ticket: TicketView; defaultOpen: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(defaultOpen)
  const [reply, setReply] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendReply() {
    const body = reply.trim()
    if (body.length < 2) return
    setSending(true)
    setError(null)
    try {
      const response = await fetch(`/api/support/tickets/${ticket.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      })
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        setError(payload.error ?? "Couldn't send your reply. Please try again.")
        return
      }
      setReply("")
      router.refresh()
    } finally {
      setSending(false)
    }
  }

  return (
    <article className="rounded-3xl bg-white p-4 shadow-[0_8px_30px_rgba(26,20,16,0.06)] md:p-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p className="text-xs tracking-wide text-[#7C6B5E]">{ticket.ticketNumber}</p>
          <h3 className="mt-0.5 font-serif text-[20px] leading-tight text-[#1A1410]">{ticket.topic}</h3>
          <p className="mt-1 text-xs text-[#7C6B5E]">
            Sent {formatWhen(ticket.createdAt)}
            {ticket.thread.length ? ` · ${ticket.thread.length} ${ticket.thread.length === 1 ? "reply" : "replies"}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs",
              ticket.statusTone === "done" ? "bg-emerald-50 text-emerald-700" : "bg-[#FDEBDD] text-[#8B3A20]"
            )}
          >
            {ticket.statusLabel}
          </span>
          <ChevronDown className={cn("size-4 text-[#7C6B5E] transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {open ? (
        <div className="mt-4 space-y-3 border-t border-[#F0E8DE] pt-4">
          <Bubble author="user" body={ticket.message} when={formatWhen(ticket.createdAt)} attachments={ticket.attachments} />
          {ticket.thread.map((m) => (
            <Bubble
              key={m.id}
              author={m.author}
              body={m.body}
              when={formatWhen(m.createdAt)}
              attachments={m.attachments}
              viaEmail={m.channel === "email"}
            />
          ))}

          <div className="pt-2">
            <label htmlFor={`reply-${ticket.id}`} className="text-sm font-medium text-[#2F241E]">
              {ticket.statusTone === "done" ? "Still need help? Reply to reopen this request." : "Add a reply"}
            </label>
            <textarea
              id={`reply-${ticket.id}`}
              value={reply}
              onChange={(e) => setReply(e.target.value.slice(0, 2000))}
              rows={3}
              placeholder="Write your message…"
              disabled={sending}
              className="mt-1 w-full rounded-xl border border-[#E9DFD3] bg-[#FCFAF7] px-3 py-2 text-sm text-[#1A1410]"
            />
            {error ? <p className="mt-1 text-xs text-[#B93838]">{error}</p> : null}
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-xs text-[#7C6B5E]">You can also reply to any of our emails about this request.</p>
              <button
                type="button"
                onClick={() => void sendReply()}
                disabled={sending || reply.trim().length < 2}
                className="inline-flex items-center gap-2 rounded-full bg-[#C75B3A] px-4 py-2 text-sm text-white hover:bg-[#B45033] disabled:opacity-50"
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : null}
                Send reply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  )
}

export function SupportTicketsClient({ tickets }: { tickets: TicketView[] }) {
  return (
    <div className={`${DASHBOARD_PAGE.narrow} space-y-5`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl text-[#1A1410]">Help requests</h1>
          <p className="mt-1 text-sm text-[#6D5E51]">Messages you&apos;ve sent our support team, and our replies.</p>
        </div>
        <Link href="/support#contact-heading" className="text-sm font-medium text-[#C75B3A] hover:text-[#B45033]">
          New request →
        </Link>
      </header>

      {tickets.length === 0 ? (
        <div className="rounded-2xl bg-white p-10 text-center">
          <LifeBuoy className="mx-auto size-10 text-[#D4CCC2]" />
          <p className="mt-4 font-serif text-xl text-[#2E241D]">No help requests yet</p>
          <p className="mt-1 text-sm text-[#6D5E51]">If something comes up, we&apos;re here.</p>
          <Link href="/support" className="mt-5 inline-flex text-sm font-medium text-[#C75B3A]">
            Visit support →
          </Link>
        </div>
      ) : (
        tickets.map((ticket, index) => (
          <TicketCard key={ticket.id} ticket={ticket} defaultOpen={index === 0 && ticket.statusTone === "open"} />
        ))
      )}
    </div>
  )
}
