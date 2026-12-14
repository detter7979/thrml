import type { createAdminClient } from "@/lib/supabase/admin"

/**
 * Zoho Mail API helpers for the support inbox (hello@usethrml.com).
 * Credentials live in platform_settings (zoho_refresh_token, zoho_client_id, zoho_client_secret).
 */

type AdminClient = ReturnType<typeof createAdminClient>

const ZOHO_API = "https://mail.zoho.com/api"

export type ZohoMessage = {
  messageId: string
  folderId: string
  subject: string
  fromAddress: string
  sender?: string
  summary?: string
  /** Milliseconds, as a string. Zoho spells this one in lowercase. */
  receivedtime?: string
  status?: string
}

export type ZohoSession = { token: string; accountId: string }

export async function refreshZohoToken(admin: AdminClient): Promise<string | null> {
  const { data: settings } = await admin
    .from("platform_settings")
    .select("key, value")
    .in("key", ["zoho_refresh_token", "zoho_access_token", "zoho_token_expiry",
                "zoho_client_id", "zoho_client_secret"])

  const byKey = new Map((settings ?? []).map(s => {
    // value column is jsonb — may be a plain string or a JSON-encoded string
    // Strip surrounding quotes that result from double-encoding
    const raw = s.value as string
    const cleaned = raw.replace(/^"+|"+$/g, "").replace(/\\"/g, '"')
    return [s.key, cleaned]
  }))
  const refreshToken = byKey.get("zoho_refresh_token")
  if (!refreshToken) return null

  // Return cached token if still valid (5 min buffer)
  const expiry = byKey.get("zoho_token_expiry")
  if (expiry && Date.now() < Number(expiry) - 300_000) {
    return byKey.get("zoho_access_token") ?? null
  }

  // Read client credentials from env first, fall back to Supabase
  const clientId = process.env.ZOHO_CLIENT_ID ?? byKey.get("zoho_client_id")
  const clientSecret = process.env.ZOHO_CLIENT_SECRET ?? byKey.get("zoho_client_secret")
  if (!clientId || !clientSecret) return null

  const res = await fetch("https://accounts.zoho.com/oauth/v2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    }),
  })

  if (!res.ok) {
    console.error("[zoho] Zoho token refresh failed", res.status)
    return null
  }

  const data = await res.json() as { access_token?: string; expires_in?: number }
  if (!data.access_token) return null

  const newExpiry = Date.now() + (data.expires_in ?? 3600) * 1000
  await admin.from("platform_settings").upsert([
    { key: "zoho_access_token", value: data.access_token },
    { key: "zoho_token_expiry", value: String(newExpiry) },
  ], { onConflict: "key" })

  return data.access_token
}

async function getZohoAccountId(token: string): Promise<string | null> {
  const res = await fetch(`${ZOHO_API}/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
  })
  if (!res.ok) return null
  const data = await res.json() as { data?: { accountId: string }[] }
  return data?.data?.[0]?.accountId ?? null
}

/** Token plus account id (cached in platform_settings). Null when Zoho isn't set up. */
export async function getZohoSession(admin: AdminClient): Promise<ZohoSession | null> {
  const token = await refreshZohoToken(admin)
  if (!token) return null
  const { data: acctSetting } = await admin.from("platform_settings").select("value").eq("key", "zoho_account_id").maybeSingle()
  let accountId = typeof acctSetting?.value === "string" ? acctSetting.value.replace(/^"+|"+$/g, "") : undefined
  if (!accountId) {
    accountId = (await getZohoAccountId(token)) ?? undefined
    if (accountId) {
      await admin.from("platform_settings").upsert({ key: "zoho_account_id", value: accountId }, { onConflict: "key" })
    }
  }
  return accountId ? { token, accountId } : null
}

function zohoDate(ms: number): string {
  const d = new Date(ms)
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]
  return `${String(d.getUTCDate()).padStart(2, "0")}-${month}-${d.getUTCFullYear()}`
}

/**
 * Searches every folder (Inbox and Sent included; Spam and Trash excluded) with Zoho's search
 * syntax, e.g. `subject:TRM-2026` or `newMails`. Only messages received since `sinceMs`.
 * Throws with Zoho's status on failure so callers can log it.
 */
export async function searchZohoMessages(
  session: ZohoSession,
  searchKey: string,
  opts: { sinceMs: number; limit?: number }
): Promise<ZohoMessage[]> {
  const params = new URLSearchParams({
    searchKey: `${searchKey}::fromDate:${zohoDate(opts.sinceMs)}`,
    // Zoho returns mail received before this time, and defaults to two minutes ago.
    receivedTime: String(Date.now() + 60_000),
    start: "1",
    limit: String(opts.limit ?? 100),
  })
  const res = await fetch(`${ZOHO_API}/accounts/${session.accountId}/messages/search?${params}`, {
    headers: { Authorization: `Zoho-oauthtoken ${session.token}` },
    cache: "no-store",
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new Error(`Zoho search failed (${res.status}): ${detail.slice(0, 200)}`)
  }
  const data = (await res.json()) as { data?: ZohoMessage[] }
  return (data?.data ?? []).filter((m) => Number(m.receivedtime ?? 0) >= opts.sinceMs)
}

/** Plain text of one message. Zoho needs the folder id for this call. */
export async function getZohoMessageText(session: ZohoSession, folderId: string, messageId: string): Promise<string> {
  const res = await fetch(
    `${ZOHO_API}/accounts/${session.accountId}/folders/${folderId}/messages/${messageId}/content`,
    { headers: { Authorization: `Zoho-oauthtoken ${session.token}` }, cache: "no-store" }
  )
  if (!res.ok) return ""
  const data = (await res.json()) as { data?: { content?: string } }
  const html = data?.data?.content ?? ""
  return html
    .replace(/<br\s*\/?>(?!\n)/gi, "\n")
    .replace(/<\/(p|div|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim()
    .slice(0, 5000)
}

export async function markZohoMessageRead(session: ZohoSession, messageId: string): Promise<void> {
  await fetch(`${ZOHO_API}/accounts/${session.accountId}/updatemessage`, {
    method: "PUT",
    headers: { Authorization: `Zoho-oauthtoken ${session.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "markAsRead", messageId: [messageId] }),
  })
}

/** Admin diagnostics: tries a few search forms and reports Zoho's status for each. No mail content. */
export async function probeZohoSearch(session: ZohoSession): Promise<Array<{ variant: string; status: number; count: number; error?: string }>> {
  const since = zohoDate(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const variants: Array<Record<string, string>> = [
    { searchKey: "subject:TRM" },
    { searchKey: `subject:TRM::fromDate:${since}` },
    { searchKey: "entire:TRM-2026-00011" },
    { searchKey: "subject:TRM", receivedTime: String(Date.now() + 60_000) },
    { searchKey: "newMails" },
  ]
  const out: Array<{ variant: string; status: number; count: number; error?: string }> = []
  for (const v of variants) {
    const params = new URLSearchParams({ ...v, start: "1", limit: "50" })
    const res = await fetch(`${ZOHO_API}/accounts/${session.accountId}/messages/search?${params}`, {
      headers: { Authorization: `Zoho-oauthtoken ${session.token}` },
      cache: "no-store",
    })
    const text = await res.text().catch(() => "")
    let count = 0
    try {
      count = ((JSON.parse(text) as { data?: unknown[] }).data ?? []).length
    } catch {}
    out.push({ variant: params.toString().replace(/&start=1&limit=50$/, ""), status: res.status, count, ...(res.ok ? {} : { error: text.slice(0, 160) }) })
  }
  return out
}
