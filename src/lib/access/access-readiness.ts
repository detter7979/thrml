/**
 * Whether a listing has the entry details its access type needs. Code and lockbox entry need
 * a code; without one, guests get no way in (the sender stops with "No code configured").
 * Returns a message to show, or null when the listing is ready.
 */
export function missingAccessDetails(listing: {
  access_type?: unknown
  access_code_template?: unknown
  access_code?: unknown
}): string | null {
  const type = typeof listing.access_type === "string" ? listing.access_type.trim().toLowerCase() : ""
  const needsCode = type === "code" || type === "lockbox" || type === "smart_lock"
  if (!needsCode) return null
  const code = [listing.access_code_template, listing.access_code].find(
    (value) => typeof value === "string" && value.trim() !== ""
  )
  if (code) return null
  return type === "lockbox"
    ? "Add the lockbox code under Access before this listing can be live."
    : "Add the door code under Access before this listing can be live."
}
