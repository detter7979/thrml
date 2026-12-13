import { requireAdmin } from "@/lib/admin-guard"

export const dynamic = "force-dynamic"
export const metadata = { title: "Email log | thrml admin" }

const STATUS_STYLE: Record<string, string> = {
  sent: "bg-emerald-50 text-emerald-700",
  failed: "bg-rose-50 text-rose-700",
  skipped: "bg-[#F3EADD] text-[#6E5B49]",
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  })
}

/** Every email the app tried to send, newest first. Filter with ?to=, ?q= (subject) or ?status=. */
export default async function AdminEmailLogPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; q?: string; status?: string }>
}) {
  const { admin } = await requireAdmin()
  const { to, q, status } = await searchParams

  let query = admin
    .from("email_deliveries")
    .select("id, created_at, to_email, subject, status, error, reply_to")
    .order("created_at", { ascending: false })
    .limit(300)
  if (to?.trim()) query = query.ilike("to_email", `%${to.trim()}%`)
  if (q?.trim()) query = query.ilike("subject", `%${q.trim()}%`)
  if (status && ["sent", "failed", "skipped"].includes(status)) query = query.eq("status", status)
  const { data: rows, error } = await query

  return (
    <div className="space-y-6 px-6 py-8">
      <div>
        <h1 className="font-serif text-3xl text-[#2A2118]">Email log</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#6E5B49]">
          Every email thrml tried to send since Dec 13, 2026: sent, failed, or skipped because the person turned that
          kind of email off. The newsletter is sent separately and isn&apos;t listed.
        </p>
      </div>

      <form className="flex flex-wrap gap-2 text-sm" action="/admin/emails">
        <input
          name="to"
          defaultValue={to ?? ""}
          placeholder="Recipient contains…"
          className="h-9 rounded-lg border border-[#DCCDBA] bg-white px-3"
        />
        <input
          name="q"
          defaultValue={q ?? ""}
          placeholder="Subject contains…"
          className="h-9 rounded-lg border border-[#DCCDBA] bg-white px-3"
        />
        <select name="status" defaultValue={status ?? ""} className="h-9 rounded-lg border border-[#DCCDBA] bg-white px-2">
          <option value="">All statuses</option>
          <option value="sent">Sent</option>
          <option value="failed">Failed</option>
          <option value="skipped">Skipped</option>
        </select>
        <button type="submit" className="h-9 rounded-lg bg-[#2A2118] px-4 text-white">
          Filter
        </button>
      </form>

      {error ? <p className="text-sm text-rose-700">{error.message}</p> : null}

      <div className="overflow-x-auto rounded-xl border border-[#E4D8C8] bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FCF8F3] text-xs text-[#6E5B49]">
            <tr>
              <th className="px-3 py-2 font-medium">When (PT)</th>
              <th className="px-3 py-2 font-medium">To</th>
              <th className="px-3 py-2 font-medium">Subject</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE5D8]">
            {(rows ?? []).length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-[#7A6A5D]">
                  No emails match.
                </td>
              </tr>
            ) : (
              (rows ?? []).map((row) => (
                <tr key={row.id as string} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-[#6E5B49]">{when(row.created_at as string)}</td>
                  <td className="px-3 py-2 text-[#2A2118]">{row.to_email as string}</td>
                  <td className="px-3 py-2 text-[#2A2118]">
                    {row.subject as string}
                    {row.error ? <p className="mt-0.5 text-xs text-rose-700">{row.error as string}</p> : null}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[row.status as string] ?? ""}`}>
                      {row.status as string}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
