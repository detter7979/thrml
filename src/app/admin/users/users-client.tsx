"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"
import { useMemo, useState } from "react"

import { useAdminDialog } from "@/components/admin/admin-dialog"
import { Button } from "@/components/ui/button"

type AdminUserRow = {
  id: string
  full_name: string | null
  email: string | null
  created_at: string | null
  intent: string
  total_bookings: number
  total_listings: number
  is_host: boolean
  is_admin: boolean
  is_banned: boolean
  ban_reason: string | null
  banned_at: string | null
  /** When a closing account is erased; null unless the owner asked to close it. */
  closes_at: string | null
  is_deleted: boolean
}

function formatDate(value: string | null) {
  if (!value) return "—"
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return "—"
  return parsed.toLocaleDateString()
}

export function AdminUsersClient({ initialRows }: { initialRows: AdminUserRow[] }) {
  const router = useRouter()
  const [rows, setRows] = useState(initialRows)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [closingOnly, setClosingOnly] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 10
  const [messagingId, setMessagingId] = useState<string | null>(null)
  const dialog = useAdminDialog()

  const closingCount = rows.filter((row) => row.closes_at).length
  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const pool = closingOnly ? rows.filter((row) => row.closes_at) : rows
    if (!normalized) return pool
    return pool.filter((row) =>
      [row.id, row.full_name ?? "", row.email ?? "", row.intent].some((value) =>
        value.toLowerCase().includes(normalized)
      )
    )
  }, [rows, query, closingOnly])
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const pageRows = filteredRows.slice((page - 1) * pageSize, page * pageSize)

  async function toggleBan(user: AdminUserRow) {
    const label = user.full_name ?? user.email ?? user.id
    let reason = ""
    if (!user.is_banned) {
      const entered = await dialog.prompt({
        title: `Ban ${label}?`,
        message:
          "They'll be signed out, their listings paused and unpaid payouts held. Upcoming bookings are not cancelled; you'll get a list to handle. They'll get an email saying how to appeal.",
        label: "Reason (kept in the audit log, not shown to the user)",
        minLength: 10,
        confirmLabel: "Ban",
        tone: "danger",
      })
      if (entered === null) return
      reason = entered
    } else {
      const entered = await dialog.prompt({
        title: `Unban ${label}?`,
        message: "Listings paused by the ban go live again and held payouts are released.",
        label: "Note for the audit log",
        confirmLabel: "Unban",
      })
      if (entered === null) return
      reason = entered
    }

    setBusyId(user.id)
    setError(null)
    setNotice(null)
    try {
      const response = await fetch(`/api/admin/users/${user.id}/toggle-ban`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string
        is_banned?: boolean
        listingsChanged?: number
        payoutsChanged?: number
        userNotified?: boolean
        upcomingBookings?: Array<{ id: string; session_date: string | null }>
      }
      if (!response.ok) {
        setError(payload.error ?? "Unable to update ban status.")
        return
      }
      const banned = Boolean(payload.is_banned)
      setRows((current) =>
        current.map((row) =>
          row.id === user.id
            ? {
                ...row,
                is_banned: banned,
                ban_reason: banned ? reason : null,
                banned_at: banned ? new Date().toISOString() : null,
              }
            : row
        )
      )
      const upcoming = payload.upcomingBookings ?? []
      setNotice(
        [
          `${label} ${banned ? "banned" : "unbanned"}.`,
          `${payload.listingsChanged ?? 0} listing(s) ${banned ? "paused" : "restored"}, ${payload.payoutsChanged ?? 0} payout(s) ${banned ? "held" : "released"}.`,
          payload.userNotified ? "User emailed." : "User was not emailed.",
          upcoming.length > 0
            ? `${upcoming.length} upcoming booking(s) need a decision: ${upcoming.map((b) => `${b.id.slice(0, 8)} (${b.session_date ?? "?"})`).join(", ")}.`
            : "No upcoming bookings.",
        ].join(" ")
      )
    } finally {
      setBusyId(null)
    }
  }

  async function restoreAccount(user: AdminUserRow) {
    const label = user.full_name ?? user.email ?? user.id
    const ok = await dialog.confirm({
      title: `Restore ${label}?`,
      message: "Their account stops closing, the listings it took offline go live again, and they get an email.",
      confirmLabel: "Restore",
    })
    if (!ok) return
    setBusyId(user.id)
    setError(null)
    setNotice(null)
    try {
      const response = await fetch(`/api/admin/users/${user.id}/restore-account`, { method: "POST" })
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string
        listingsRestored?: number
        userNotified?: boolean
      }
      if (!response.ok) {
        setError(payload.error ?? "Unable to restore account.")
        return
      }
      setRows((current) => current.map((row) => (row.id === user.id ? { ...row, closes_at: null } : row)))
      setNotice(
        `${label} restored. ${payload.listingsRestored ?? 0} listing(s) back online. ${payload.userNotified ? "User emailed." : "User was not emailed."}`
      )
    } finally {
      setBusyId(null)
    }
  }

  async function toggleAdmin(userId: string) {
    setBusyId(userId)
    setError(null)
    try {
      const response = await fetch(`/api/admin/users/${userId}/toggle-admin`, { method: "PATCH" })
      const payload = (await response.json().catch(() => ({}))) as { error?: string; is_admin?: boolean }
      if (!response.ok) {
        setError(payload.error ?? "Unable to toggle admin.")
        return
      }
      setRows((current) =>
        current.map((row) => (row.id === userId ? { ...row, is_admin: Boolean(payload.is_admin) } : row))
      )
    } finally {
      setBusyId(null)
    }
  }

  async function openUserInbox(user: AdminUserRow) {
    setMessagingId(user.id)
    setError(null)
    try {
      const response = await fetch("/api/admin/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: user.id }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string
        conversationId?: string
      }
      if (!response.ok || !payload.conversationId) {
        setError(payload.error ?? "Unable to open conversation.")
        return
      }
      router.push(`/admin/inbox/messages?conversationId=${payload.conversationId}`)
    } finally {
      setMessagingId(null)
    }
  }

  return (
    <div className="space-y-4 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-3xl text-[#2A2118]">User management</h1>
        <p className="text-sm text-[#6E5B49]">{filteredRows.length} users</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-[#8D7864]" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
            placeholder="Search name, email, id, intent..."
            className="w-full rounded-xl border border-[#D9CBB8] bg-[#FCF8F3] py-2 pr-3 pl-9 text-sm text-[#2A2118]"
          />
        </label>
        <div className="flex items-center gap-2 text-xs text-[#6E5B49]">
          {closingCount > 0 || closingOnly ? (
            <Button
              size="sm"
              variant="outline"
              className="border-[#CDBCA8] bg-[#FCF8F3] text-[#2A2118] hover:bg-[#E6D8C6]"
              onClick={() => {
                setClosingOnly((current) => !current)
                setPage(1)
              }}
            >
              {closingOnly ? "Show all users" : `Closing accounts (${closingCount})`}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            className="border-[#CDBCA8] bg-[#FCF8F3] text-[#2A2118] hover:bg-[#E6D8C6]"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Prev
          </Button>
          <span>
            Page {page} / {pageCount}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="border-[#CDBCA8] bg-[#FCF8F3] text-[#2A2118] hover:bg-[#E6D8C6]"
            disabled={page >= pageCount}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
          >
            Next
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-xl border border-[#CDBCA8] bg-[#FCF8F3] px-3 py-2 text-sm text-[#2A2118]">
          {notice}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[#D9CBB8] bg-[#FCF8F3]">
        <table className="min-w-[1300px] w-full text-xs">
          <thead>
            <tr className="border-b border-[#D9CBB8] bg-[#F1E7DA]">
              {[
                "User ID",
                "Name",
                "Email",
                "Joined",
                "Intent",
                "Bookings",
                "Listings",
                "Is host",
                "Is admin",
                "Banned",
                "Actions",
              ].map(
                (h) => (
                  <th key={h} className="px-3 py-3 text-left font-medium uppercase tracking-wide text-[#6E5B49]">
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={row.id} className="border-b border-[#E4D8C8] hover:bg-[#EFE3D3]/50">
                <td
                  className="px-3 py-2 text-[#7A6553]"
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace' }}
                >
                  {row.id.slice(0, 8)}
                </td>
                <td className="px-3 py-2 text-[#2A2118]">
                  {row.full_name ?? "—"}
                  {row.closes_at ? (
                    <p className="mt-0.5 text-[11px] font-medium text-rose-700">
                      {new Date(row.closes_at) > new Date()
                        ? `Closes ${formatDate(row.closes_at)}`
                        : "Closing · waiting on a booking or payout"}
                    </p>
                  ) : row.is_deleted ? (
                    <p className="mt-0.5 text-[11px] text-[#6E5B49]">Erased, can&apos;t be restored</p>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-[#6E5B49]">{row.email ?? "—"}</td>
                <td className="px-3 py-2 text-[#6E5B49]">{formatDate(row.created_at)}</td>
                <td className="px-3 py-2 text-[#6E5B49] capitalize">{row.intent}</td>
                <td className="px-3 py-2 text-[#2A2118]">{row.total_bookings}</td>
                <td className="px-3 py-2 text-[#2A2118]">{row.total_listings}</td>
                <td className="px-3 py-2 text-[#6E5B49]">{row.is_host ? "Yes" : "No"}</td>
                <td className="px-3 py-2 text-[#6E5B49]">{row.is_admin ? "Yes" : "No"}</td>
                <td className="px-3 py-2">
                  <span className={row.is_banned ? "font-medium text-rose-700" : "text-[#6E5B49]"}>
                    {row.is_banned ? "Yes" : "No"}
                  </span>
                  {row.is_banned && (row.ban_reason || row.banned_at) ? (
                    <p className="mt-0.5 max-w-[220px] text-[11px] leading-snug text-[#6E5B49]" title={row.ban_reason ?? undefined}>
                      {formatDate(row.banned_at)}
                      {row.ban_reason ? ` · ${row.ban_reason}` : ""}
                    </p>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-2">
                    {row.closes_at ? (
                      <Button
                        size="sm"
                        className="h-7 border border-[#B15538] bg-[#C75B3A] text-xs text-white hover:bg-[#AF4D31]"
                        disabled={busyId === row.id}
                        onClick={() => void restoreAccount(row)}
                      >
                        Restore account
                      </Button>
                    ) : null}
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="h-7 border-[#CDBCA8] bg-[#FCF8F3] text-xs text-[#2A2118] hover:bg-[#E6D8C6]"
                    >
                      <Link href={`/admin/bookings?userId=${row.id}`}>View bookings</Link>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 border-[#CDBCA8] bg-[#FCF8F3] text-xs text-[#2A2118] hover:bg-[#E6D8C6]"
                      disabled={messagingId === row.id}
                      onClick={() => void openUserInbox(row)}
                    >
                      {messagingId === row.id
                        ? "Opening..."
                        : row.is_host
                          ? "Message host"
                          : "Message user"}
                    </Button>
                    <Button
                      size="sm"
                      className="h-7 border border-[#B15538] bg-[#C75B3A] text-xs text-white hover:bg-[#AF4D31]"
                      disabled={busyId === row.id}
                      onClick={() => toggleAdmin(row.id)}
                    >
                      {row.is_admin ? "Remove admin" : "Make admin"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className={
                        row.is_banned
                          ? "h-7 border-[#CDBCA8] bg-[#FCF8F3] text-xs text-[#2A2118] hover:bg-[#E6D8C6]"
                          : "h-7 border-rose-400 bg-rose-50 text-xs text-rose-800 hover:bg-rose-100"
                      }
                      disabled={busyId === row.id}
                      onClick={() => void toggleBan(row)}
                    >
                      {row.is_banned ? "Unban user" : "Ban user"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
