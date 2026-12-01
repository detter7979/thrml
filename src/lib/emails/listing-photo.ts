import type { SupabaseClient } from "@supabase/supabase-js"

import { listingPhotoThumbnailUrl } from "@/lib/listings/thumbnail-url"
import { createAdminClient } from "@/lib/supabase/admin"

/** Turns a stored listing photo (full URL or a path in the listing-photos bucket) into a public URL. */
export function resolveListingStorageUrl(supabase: SupabaseClient, raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed
  const normalizedPath = trimmed.replace(/^\/+/, "").replace(/^listing-photos\//, "")
  const { data } = supabase.storage.from("listing-photos").getPublicUrl(normalizedPath)
  return data.publicUrl || null
}

/**
 * The listing's cover photo (lowest order_index), cropped to the email header frame (16:10 at 2x).
 * Null when the listing has no photos, so callers can fall back to an illustration.
 */
export async function listingCoverPhotoForEmail(listingId: string | null | undefined): Promise<string | null> {
  if (!listingId) return null
  try {
    const admin = createAdminClient()
    const { data } = await admin
      .from("listing_photos")
      .select("url, order_index")
      .eq("listing_id", listingId)
      .order("order_index", { ascending: true, nullsFirst: false })
      .limit(5)
    for (const row of data ?? []) {
      const resolved = resolveListingStorageUrl(admin, row.url)
      if (resolved) {
        return listingPhotoThumbnailUrl(resolved, { width: 1120, height: 700, quality: 78, resize: "cover" })
      }
    }
  } catch (error) {
    console.error("[emails] listing cover photo lookup failed", { listingId, error })
  }
  return null
}
