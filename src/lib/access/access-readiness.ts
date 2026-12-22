/**
 * Whether a listing has the entry details its access type needs. Code and lockbox entry need
 * a code; without one, guests get no way in (the sender stops with "No code configured").
 * Returns a message to show, or null when the listing is ready.
 */
export function missingAccessDetails(listing: {
  access_type?: unknown
  access_code_template?: unknown
  access_code?: unknown
  /** "dynamic": the host sets a code per booking from My listings, so no standing code is needed. */
  access_code_type?: unknown
}): string | null {
  const type = typeof listing.access_type === "string" ? listing.access_type.trim().toLowerCase() : ""
  const needsCode = type === "code" || type === "lockbox" || type === "smart_lock"
  if (!needsCode) return null
  if (listing.access_code_type === "dynamic") return null
  const code = [listing.access_code_template, listing.access_code].find(
    (value) => typeof value === "string" && value.trim() !== ""
  )
  if (code) return null
  return type === "lockbox"
    ? "Add the lockbox code under Access before this listing can be live."
    : "Add the door code under Access before this listing can be live."
}

/**
 * The new-listing form asks "How do guests access the space?" (access_method). The rest of the
 * app (access emails, the edit page, approval) reads access_type. These keep the two in step.
 */
export type ListingAccessMethod = "host_greets_in_person" | "lockbox_keypad" | "smart_lock" | "door_open_no_lock" | "other"
export type ListingAccessType = "code" | "lockbox" | "host_onsite" | "other"

export function accessTypeForMethod(method: string | null | undefined): ListingAccessType {
  switch (method) {
    case "smart_lock":
      return "code"
    case "lockbox_keypad":
      return "lockbox"
    case "host_greets_in_person":
      return "host_onsite"
    default:
      return "other"
  }
}

export function accessMethodForType(type: string | null | undefined): ListingAccessMethod {
  switch (type) {
    case "code":
    case "smart_lock":
      return "smart_lock"
    case "lockbox":
      return "lockbox_keypad"
    case "host_onsite":
      return "host_greets_in_person"
    default:
      return "other"
  }
}

/** Methods where guests need a code the host must give us. */
export function methodNeedsCode(method: string | null | undefined): boolean {
  return method === "smart_lock" || method === "lockbox_keypad"
}
