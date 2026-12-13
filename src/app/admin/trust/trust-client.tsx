"use client"

import Link from "next/link"
import { useState } from "react"

import { useAdminDialog } from "@/components/admin/admin-dialog"
import { MediaViewer } from "@/components/admin/media-viewer"
import { Button } from "@/components/ui/button"

export type BannedRow = { id: string; name: string; banned_at: string | null; ban_reason: string | null }

export type TrustUserRow = {
  id: string
  name: string
  is_banned: boolean
  flagged: boolean
  reasons: string[]
  strikes: number
  open_reports: number
  last_reviewed_at: string | null
  last_review_note: string | null
}

export type TrustReportRow = {
  id: string
  booking_id: string
  listing_title: string
  reporter_name: string
  subject_id: string
  subject_name: string
  kind_label: string
  details: string
  facts: string[]
  photos: string[]
  status: "open" | "upheld" | "dismissed"
  admin_note: string | null
  created_at: string
}

const outline = "h-7 border-[#CDBCA8] bg-[#FCF8F3] text-xs text-[#2A2118] hover:bg-[#E6D8C6]"

function formatDate(value: string | null) {
  if (!value) return "—"
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString()
}

export function TrustClient({
  initialUsers,
  initialReports,
  initialBanned,
}: {
  initialUsers: TrustUserRow[]
  initialReports: TrustReportRow[]
  initialBanned: BannedRow[]
}) {
  const [users, setUsers] = useState(initialUsers)
  const [banned, setBanned] = useState(initialBanned)
  const [reports, setReports] = useState(initialReports)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(false)
  const dialog = useAdminDialog()

  async function call(url: string, method: string, body: unknown) {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string }
    if (!response.ok) throw new Error(payload.error ?? "Request failed")
    return payload
  }

  async function decide(report: TrustReportRow, status: "upheld" | "dismissed" | "open") {
    const note = await dialog.prompt(
      status === "upheld"
        ? {
            title: `Uphold this report against ${report.subject_name}?`,
            message: "It counts as a strike. The host who reported it gets an email saying action was taken, without details.",
            label: "Note for the audit log",
            minLength: 5,
            confirmLabel: "Uphold",
            tone: "danger",
          }
        : status === "dismissed"
          ? {
              title: "Dismiss this report?",
              message: "It won't count against anyone. The host who reported it gets an email saying no action was taken.",
              label: "Note for the audit log",
              confirmLabel: "Dismiss",
            }
          : { title: "Reopen this report?", label: "Note for the audit log", confirmLabel: "Reopen" }
    )
    if (note === null) return
    setBusy(report.id)
    setError(null)
    try {
      await call(`/api/admin/booking-reports/${report.id}`, "PATCH", { status, note: note.trim() || undefined })
      setReports((rows) => rows.map((r) => (r.id === report.id ? { ...r, status, admin_note: note.trim() || null } : r)))
      setNotice("Saved. Flags update when you reload the page.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save")
    } finally {
      setBusy(null)
    }
  }

  async function markReviewed(user: TrustUserRow) {
    const note = await dialog.prompt({
      title: `Mark ${user.name} as reviewed?`,
      message: "No action is taken. They leave this list until new reports or ratings come in.",
      label: "Note for the audit log",
      minLength: 3,
      confirmLabel: "Mark reviewed",
    })
    if (note === null) return
    setBusy(user.id)
    setError(null)
    try {
      await call(`/api/admin/users/${user.id}/trust-review`, "POST", { note: note.trim() })
      setUsers((rows) => rows.filter((u) => u.id !== user.id))
      setNotice(`${user.name} marked as reviewed.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save")
    } finally {
      setBusy(null)
    }
  }

  async function ban(user: TrustUserRow) {
    const reason = await dialog.prompt({
      title: `Ban ${user.name}?`,
      message:
        "They'll be signed out, their listings paused and unpaid payouts held. Upcoming bookings are not cancelled; you'll get a list. They'll be emailed how to appeal.",
      label: "Reason (kept in the audit log, not shown to them)",
      defaultValue: user.reasons.join("; "),
      minLength: 10,
      confirmLabel: "Ban",
      tone: "danger",
    })
    if (reason === null) return
    setBusy(user.id)
    setError(null)
    try {
      const payload = await call(`/api/admin/users/${user.id}/toggle-ban`, "PATCH", { reason: reason.trim() })
      const upcoming = (payload.upcomingBookings as Array<{ id: string; session_date: string | null }> | undefined) ?? []
      setUsers((rows) => rows.map((u) => (u.id === user.id ? { ...u, is_banned: true } : u)))
      setBanned((rows) => [
        { id: user.id, name: user.name, banned_at: new Date().toISOString(), ban_reason: reason.trim() },
        ...rows.filter((b) => b.id !== user.id),
      ])
      setNotice(
        `${user.name} banned. ${upcoming.length ? `${upcoming.length} upcoming booking(s) need a decision: ${upcoming.map((b) => `${b.id.slice(0, 8)} (${b.session_date ?? "?"})`).join(", ")}.` : "No upcoming bookings."}`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't ban")
    } finally {
      setBusy(null)
    }
  }

  async function unban(user: { id: string; name: string }) {
    const note = await dialog.prompt({
      title: `Unban ${user.name}?`,
      message: "Listings paused by the ban go live again and held payouts are released. They're emailed that their account is restored.",
      label: "Note for the audit log",
      confirmLabel: "Unban",
    })
    if (note === null) return
    setBusy(user.id)
    setError(null)
    try {
      await call(`/api/admin/users/${user.id}/toggle-ban`, "PATCH", { reason: note.trim() })
      setUsers((rows) => rows.map((u) => (u.id === user.id ? { ...u, is_banned: false } : u)))
      setBanned((rows) => rows.filter((b) => b.id !== user.id))
      setNotice(`${user.name} unbanned. Listings paused by the ban are live again and held payouts released.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't unban")
    } finally {
      setBusy(null)
    }
  }

  const visibleReports = reports.filter((r) => showResolved || r.status === "open")

  return (
    <div className="space-y-8 px-6 py-8">
      <div>
        <h1 className="font-serif text-3xl text-[#2A2118]">Trust &amp; safety</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#6E5B49]">
          People here have repeated reports, upheld strikes, low ratings or host-side problems in the last 180 days.
          Nothing here bans anyone automatically. Open reports from a single person don&apos;t flag anyone on their own.
        </p>
      </div>

      {error ? <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-[#CDBCA8] bg-[#FCF8F3] px-3 py-2 text-sm text-[#2A2118]">{notice}</div> : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium text-[#2A2118]">Needs review ({users.filter((u) => u.flagged && !u.is_banned).length})</h2>
        {users.length === 0 ? (
          <p className="text-sm text-[#7A6A5D]">Nobody needs review right now.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {users.map((user) => (
              <div key={user.id} className="rounded-xl border border-[#E4D8C8] bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-[#2A2118]">
                      {user.name}
                      {user.is_banned ? <span className="ml-2 text-xs text-rose-700">Banned</span> : null}
                      {!user.flagged ? <span className="ml-2 text-xs text-[#7A6A5D]">Watching</span> : null}
                    </p>
                    <p className="text-xs text-[#7A6A5D]">
                      {user.strikes} strike{user.strikes === 1 ? "" : "s"} · {user.open_reports} open report
                      {user.open_reports === 1 ? "" : "s"}
                      {user.last_reviewed_at ? ` · last reviewed ${formatDate(user.last_reviewed_at)}` : ""}
                    </p>
                  </div>
                </div>
                {user.reasons.length ? (
                  <ul className="mt-2 list-disc pl-5 text-sm text-[#2A2118]">
                    {user.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-[#6E5B49]">Has open reports from one person; not flagged yet.</p>
                )}
                {user.last_review_note ? (
                  <p className="mt-2 text-xs text-[#7A6A5D]">Last review: {user.last_review_note}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline" className={outline}>
                    <Link href={`/admin/bookings?userId=${user.id}`}>Bookings</Link>
                  </Button>
                  {!user.is_banned ? (
                    <>
                      <Button size="sm" variant="outline" className={outline} disabled={busy === user.id} onClick={() => void markReviewed(user)}>
                        Reviewed, no action
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 border-rose-400 bg-rose-50 text-xs text-rose-800 hover:bg-rose-100"
                        disabled={busy === user.id}
                        onClick={() => void ban(user)}
                      >
                        Ban
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className={outline}
                      disabled={busy === user.id}
                      onClick={() => void unban(user)}
                    >
                      Unban
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium text-[#2A2118]">Banned accounts ({banned.length})</h2>
        {banned.length === 0 ? (
          <p className="text-sm text-[#7A6A5D]">Nobody is banned.</p>
        ) : (
          <div className="divide-y divide-[#EFE5D8] rounded-xl border border-[#E4D8C8] bg-white">
            {banned.map((b) => (
              <div key={b.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-[#2A2118]">{b.name}</p>
                  <p className="text-xs text-[#7A6A5D]">
                    {b.banned_at ? `Banned ${formatDate(b.banned_at)}` : "Banned"}
                    {b.ban_reason ? ` · ${b.ban_reason}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button asChild size="sm" variant="outline" className={outline}>
                    <Link href={`/admin/bookings?userId=${b.id}`}>Bookings</Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className={outline}
                    disabled={busy === b.id}
                    onClick={() => void unban(b)}
                  >
                    Unban
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-[#2A2118]">Host reports ({reports.filter((r) => r.status === "open").length} open)</h2>
          <label className="flex items-center gap-2 text-xs text-[#6E5B49]">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
            Show resolved
          </label>
        </div>
        {visibleReports.length === 0 ? (
          <p className="text-sm text-[#7A6A5D]">No reports to review.</p>
        ) : (
          visibleReports.map((report) => (
            <div key={report.id} className="rounded-xl border border-[#E4D8C8] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-[#2A2118]">{report.kind_label}</p>
                  <p className="text-xs text-[#7A6A5D]">
                    {report.reporter_name} (host) about {report.subject_name} · {report.listing_title} ·{" "}
                    {formatDate(report.created_at)} ·{" "}
                    <Link className="underline" href={`/admin/bookings?userId=${report.subject_id}`}>
                      booking {report.booking_id.slice(0, 8)}
                    </Link>
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    report.status === "open"
                      ? "bg-amber-100 text-amber-800"
                      : report.status === "upheld"
                        ? "bg-rose-100 text-rose-800"
                        : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {report.status}
                </span>
              </div>
              {report.facts.length ? <p className="mt-2 text-sm text-[#2A2118]">{report.facts.join(" · ")}</p> : null}
              <p className="mt-2 whitespace-pre-wrap text-sm text-[#2A2118]">{report.details}</p>
              {report.photos.length ? (
                <div className="mt-2">
                  <MediaViewer items={report.photos.map((url, i) => ({ url, name: `Photo ${i + 1}` }))} label="Photo" />
                </div>
              ) : null}
              {report.admin_note ? <p className="mt-2 text-xs text-[#7A6A5D]">Note: {report.admin_note}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {report.status !== "upheld" ? (
                  <Button size="sm" variant="outline" className={outline} disabled={busy === report.id} onClick={() => void decide(report, "upheld")}>
                    Uphold (strike)
                  </Button>
                ) : null}
                {report.status !== "dismissed" ? (
                  <Button size="sm" variant="outline" className={outline} disabled={busy === report.id} onClick={() => void decide(report, "dismissed")}>
                    Dismiss
                  </Button>
                ) : null}
                {report.status !== "open" ? (
                  <Button size="sm" variant="outline" className={outline} disabled={busy === report.id} onClick={() => void decide(report, "open")}>
                    Reopen
                  </Button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  )
}
