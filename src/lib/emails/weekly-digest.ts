import type { SupabaseClient } from "@supabase/supabase-js"

import { formatMoney } from "@/lib/cancellations"
import { renderThrmlEmail, buildPlainText } from "@/lib/emails/render-layout"
import { guestBookingsOpen } from "@/lib/host/host-funnel"
import { guestLaunchLabel } from "@/lib/launch-config"
import { getServiceLabel } from "@/lib/feeds/get-listings-for-feed"
import { listingPhotoThumbnailUrl } from "@/lib/listings/thumbnail-url"

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "")

export const DIGEST_SELECT =
  "id, title, service_type, session_type, fixed_session_price, price_solo, location_city, city, location_state, state, country, location, created_at, instant_book, listing_photos(url, order_index), listing_ratings(avg_overall, review_count)"

export type DigestListingRow = {
  id: string
  title: string | null
  service_type: string | null
  session_type: string | null
  fixed_session_price: number | null
  price_solo: number | null
  location_city: string | null
  city: string | null
  location_state: string | null
  state: string | null
  country: string | null
  location: string | null
  created_at: string
  instant_book: boolean | null
  listing_photos: { url: string | null; order_index: number | null }[] | null
  listing_ratings:
    | { avg_overall: number | null; review_count: number | null }
    | { avg_overall: number | null; review_count: number | null }[]
    | null
}

export type WeeklyDigestSubscriber = {
  email: string
  market_city: string | null
  market_state: string | null
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function deriveLocation(listing: DigestListingRow): string {
  const city =
    (typeof listing.city === "string" && listing.city.trim()) ||
    (typeof listing.location_city === "string" && listing.location_city.trim()) ||
    ""
  const state =
    (typeof listing.state === "string" && listing.state.trim()) ||
    (typeof listing.location_state === "string" && listing.location_state.trim()) ||
    ""
  const country = typeof listing.country === "string" ? listing.country.trim() : ""
  const parts: string[] = []
  const seen = new Set<string>()
  for (const part of [city, state, country]) {
    if (!part) continue
    const key = part.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    parts.push(part)
  }
  if (parts.length > 0) return parts.join(", ")
  const fallback =
    (typeof listing.location === "string" && listing.location.trim()) || "Location on listing page"
  return fallback
}

function listingPriceLabel(row: DigestListingRow): string {
  const isFixed = row.session_type === "fixed_session"
  const n = isFixed ? Number(row.fixed_session_price ?? 0) : Number(row.price_solo ?? 0)
  if (!Number.isFinite(n) || n <= 0) return "See listing"
  if (isFixed) return `${formatMoney(n)} / session`
  return `${formatMoney(n)} / hr`
}

function resolveListingStorageUrl(supabase: SupabaseClient, raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed
  const normalizedPath = trimmed.replace(/^\/+/, "").replace(/^listing-photos\//, "")
  const { data } = supabase.storage.from("listing-photos").getPublicUrl(normalizedPath)
  return data.publicUrl || null
}

function bestPhotoUrl(
  supabase: SupabaseClient,
  row: DigestListingRow,
  size: { width: number; height: number; quality: number } = { width: 532, height: 332, quality: 78 }
): string | null {
  const sorted = [...(row.listing_photos ?? [])].sort(
    (a, b) => (a.order_index ?? 999) - (b.order_index ?? 999)
  )
  for (const p of sorted) {
    const resolved = resolveListingStorageUrl(supabase, p.url)
    if (resolved) {
      return listingPhotoThumbnailUrl(resolved, { ...size, resize: "cover" })
    }
  }
  return null
}

function firstRating(row: DigestListingRow) {
  const lr = row.listing_ratings
  if (!lr) return null
  return Array.isArray(lr) ? lr[0] : lr
}

function ratingLine(row: DigestListingRow): string | null {
  const r = firstRating(row)
  const avg = r?.avg_overall
  const count = r?.review_count
  if (typeof avg !== "number" || !Number.isFinite(avg)) return null
  const c = typeof count === "number" && count > 0 ? ` (${count})` : ""
  return `${avg.toFixed(1)}★${c}`
}

function normalizeMarketKey(locationLabel: string): string {
  return locationLabel.split(",")[0]?.trim().toLowerCase() ?? ""
}

/** Prefer one listing per metro/area so the digest reads like a marketplace snapshot. */
export function pickDiverseRecentListings(rows: DigestListingRow[], max: number): DigestListingRow[] {
  const picked: DigestListingRow[] = []
  const seenKeys = new Set<string>()
  for (const row of rows) {
    const key = normalizeMarketKey(deriveLocation(row)) || row.id
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    picked.push(row)
    if (picked.length >= max) break
  }
  if (picked.length >= max) return picked
  for (const row of rows) {
    if (picked.some((p) => p.id === row.id)) continue
    picked.push(row)
    if (picked.length >= max) break
  }
  return picked
}

function activeListingQuery(supabase: SupabaseClient, sinceIso: string | null) {
  let q = supabase
    .from("listings")
    .select(DIGEST_SELECT)
    .eq("is_active", true)
    .eq("is_deleted", false)
    .eq("is_draft", false)
    .order("created_at", { ascending: false })
    .limit(48)
  if (sinceIso) q = q.gte("created_at", sinceIso)
  return q
}

export async function countNewListingsThisWeek(supabase: SupabaseClient): Promise<number> {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const { count } = await supabase
    .from("listings")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true)
    .eq("is_deleted", false)
    .eq("is_draft", false)
    .gte("created_at", since)
  return count ?? 0
}

export async function fetchListingsForWeeklyDigest(
  supabase: SupabaseClient,
  options: { marketCity: string | null; marketState: string | null; newThisWeekCount?: number }
): Promise<{ rows: DigestListingRow[]; usedMarketFilter: boolean; newThisWeekCount: number }> {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const newThisWeekCount =
    typeof options.newThisWeekCount === "number"
      ? options.newThisWeekCount
      : await countNewListingsThisWeek(supabase)

  const city = options.marketCity?.trim().replaceAll(",", " ") ?? ""

  if (city.length >= 2) {
    const safe = city.replaceAll("%", "").replaceAll("_", "").trim()
    const pattern = `%${safe}%`
    const { data: marketRows, error: marketError } = await supabase
      .from("listings")
      .select(DIGEST_SELECT)
      .eq("is_active", true)
      .eq("is_deleted", false)
      .eq("is_draft", false)
      .gte("created_at", since)
      .or(`city.ilike.${pattern},location_city.ilike.${pattern}`)
      .order("created_at", { ascending: false })
      .limit(24)

    if (!marketError && marketRows?.length) {
      return {
        rows: (marketRows as DigestListingRow[]).slice(0, 6),
        usedMarketFilter: true,
        newThisWeekCount,
      }
    }
  }

  const { data: weekRows } = await activeListingQuery(supabase, since)
  const week = (weekRows ?? []) as DigestListingRow[]
  if (week.length >= 3) {
    return { rows: pickDiverseRecentListings(week, 6), usedMarketFilter: false, newThisWeekCount }
  }

  const { data: fallbackRows } = await activeListingQuery(supabase, null)
  const fallback = (fallbackRows ?? []) as DigestListingRow[]
  return {
    rows: pickDiverseRecentListings(fallback, 6),
    usedMarketFilter: false,
    newThisWeekCount,
  }
}

function renderListingCardHtml(supabase: SupabaseClient, row: DigestListingRow): string {
  const url = `${APP_URL}/listings/${row.id}`
  const title = escapeHtml(row.title?.trim() || "Wellness space")
  const location = escapeHtml(deriveLocation(row))
  const typeLabel = escapeHtml(getServiceLabel(row.service_type ?? "wellness_space"))
  const price = escapeHtml(listingPriceLabel(row))
  const rating = ratingLine(row)
  const ratingHtml = rating
    ? `<span style="color:#7A6355;font-size:13px;font-weight:400;">${escapeHtml(rating)}</span>`
    : ""
  const instant = row.instant_book === true ? ` &middot; Instant book` : ""
  const imgUrl = bestPhotoUrl(supabase, row)
  const imageBlock = imgUrl
    ? `<a href="${url}" style="text-decoration:none;color:inherit;display:block;line-height:0;font-size:0;">
        <img src="${escapeHtml(imgUrl)}" alt="" width="504" height="314" style="display:block;width:100%;max-width:504px;height:auto;border:0;background:#E9DED4;" />
      </a>`
      : `<a href="${url}" style="display:block;text-decoration:none;background:#EDE8E2;height:240px;line-height:240px;font-size:0;">&nbsp;</a>`

  return `
  <table role="presentation" class="t-panel" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px;border-collapse:separate;border:1px solid #DDD4C8;border-radius:16px;overflow:hidden;background:#fff;">
    <tr>
      <td style="padding:0;line-height:0;font-size:0;">${imageBlock}</td>
    </tr>
    <tr>
      <td style="padding:18px 18px 20px;">
        <p class="t-kicker" style="margin:0 0 8px;font-size:11px;font-weight:500;letter-spacing:0.16em;text-transform:uppercase;color:#A8472B;">${typeLabel}${instant}</p>
        <h2 style="margin:0 0 6px;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.2;font-weight:400;">
          <a href="${url}" class="t-ink" style="color:#1A1410;text-decoration:none;">${title}</a>
        </h2>
        <p class="t-muted" style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#7A6355;">${location}</p>
        <p class="t-ink" style="margin:0;font-size:15px;font-weight:500;color:#1A1410;">${price}${ratingHtml ? ` &middot; ${ratingHtml}` : ""}</p>
        <p style="margin:14px 0 0;">
          <a href="${url}" class="t-ink" style="display:inline-block;font-size:14px;font-weight:500;color:#1A1410;text-decoration:underline;">View sauna</a>
        </p>
      </td>
    </tr>
  </table>`
}

/**
 * Compact horizontal card (thumbnail left, details right) for short lists
 * like saved-spaces reminders. Same email-safe table markup as the digest card.
 */
export function renderListingCardCompactHtml(supabase: SupabaseClient, row: DigestListingRow): string {
  const url = `${APP_URL}/listings/${row.id}`
  const title = escapeHtml(row.title?.trim() || "Wellness space")
  const location = escapeHtml(deriveLocation(row))
  const typeLabel = escapeHtml(getServiceLabel(row.service_type ?? "wellness_space"))
  const price = escapeHtml(listingPriceLabel(row))
  const rating = ratingLine(row)
  const imgUrl = bestPhotoUrl(supabase, row, { width: 264, height: 198, quality: 74 })
  const imageBlock = imgUrl
    ? `<a href="${url}" style="text-decoration:none;display:block;line-height:0;font-size:0;">
        <img src="${escapeHtml(imgUrl)}" alt="${title}" width="132" height="99" style="display:block;width:132px;height:99px;border:0;background:#E9DED4;" />
      </a>`
    : `<a href="${url}" style="display:block;text-decoration:none;width:132px;height:99px;background:#EDE8E2;font-size:0;line-height:99px;">&nbsp;</a>`

  return `
  <table role="presentation" class="t-panel" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 12px;border-collapse:separate;border:1px solid #DDD4C8;border-radius:16px;overflow:hidden;background:#fff;">
    <tr>
      <td width="132" style="padding:0;line-height:0;font-size:0;vertical-align:top;">${imageBlock}</td>
      <td style="padding:12px 16px;vertical-align:top;">
        <p class="t-kicker" style="margin:0 0 4px;font-size:10px;font-weight:500;letter-spacing:0.16em;text-transform:uppercase;color:#A8472B;">${typeLabel}</p>
        <p style="margin:0 0 4px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.25;font-weight:400;">
          <a href="${url}" class="t-ink" style="color:#1A1410;text-decoration:none;">${title}</a>
        </p>
        <p class="t-muted" style="margin:0 0 6px;font-size:13px;line-height:1.4;color:#7A6355;">${location}</p>
        <p class="t-ink" style="margin:0;font-size:14px;font-weight:500;color:#1A1410;">${price}${rating ? ` &middot; <span style="color:#7A6355;font-size:12px;font-weight:400;">${escapeHtml(rating)}</span>` : ""}</p>
      </td>
    </tr>
  </table>`
}

export async function buildWeeklyDigestEmail(args: {
  supabase: SupabaseClient
  unsubUrl: string
  exploreUrl: string
  listings: DigestListingRow[]
  newThisWeekCount: number
  usedMarketFilter: boolean
  marketCity: string | null
}): Promise<{ subject: string; html: string; text: string }> {
  const { listings, newThisWeekCount, usedMarketFilter, marketCity, exploreUrl, unsubUrl } = args
  const metro = marketCity?.trim() ?? ""

  const open = guestBookingsOpen()
  const launch = guestLaunchLabel()
  const where = usedMarketFilter && metro ? ` in ${metro}` : ""
  const n = newThisWeekCount
  const subject = open
    ? n > 0
      ? `${n} new sauna${n === 1 ? "" : "s"}${where} this week`
      : `Private saunas${where} you can book this week`
    : n > 0
      ? `${n} new sauna${n === 1 ? "" : "s"} on thrml this week`
      : `A look at thrml before ${launch}`

  const intro = open
    ? n > 0
      ? `Here are the newest saunas on thrml${usedMarketFilter && metro ? ` in <strong>${escapeHtml(metro)}</strong>` : ""}. Book one by the session, no membership.`
      : `A few private saunas${usedMarketFilter && metro ? ` in <strong>${escapeHtml(metro)}</strong>` : ""} worth a look this week.`
    : `Bookings open ${launch}. Here are some of the saunas you'll be able to book, so you can save your favorites now.`

  const cardsHtml = listings.map((row) => renderListingCardHtml(args.supabase, row)).join("\n")

  const cardsOrFallback =
    listings.length > 0
      ? cardsHtml
      : `<p class="t-text" style="font-size:16px;line-height:1.6;color:#5A4A3F;margin:0;">See the saunas on thrml. New hosts join every week.</p>`

  const layout = {
    preview: subject,
    kicker: "This week",
    title: open ? "Saunas worth a look." : "Before we open.",
    contentHtml: `<p class="t-text" style="margin:0 0 22px;font-size:16px;line-height:1.6;color:#5A4A3F;">${intro}</p>${cardsOrFallback}`,
    cta: { label: open ? "See all saunas" : "Look around", href: exploreUrl },
    footnote: `Unsubscribe: ${unsubUrl}`,
  }

  const html = await renderThrmlEmail(layout)

  let text = buildPlainText(layout)
  for (const row of listings) {
    const loc = deriveLocation(row)
    text += `\n• ${row.title ?? "Listing"}, ${loc}, ${listingPriceLabel(row)}\n  ${APP_URL}/listings/${row.id}`
  }
  text += `\nExplore: ${exploreUrl}\nUnsubscribe: ${unsubUrl}`

  return { subject, html, text }
}
