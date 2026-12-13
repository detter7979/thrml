import { marketDateString } from "@/lib/session-time"
import { NextRequest, NextResponse } from "next/server"

import { assertPublishableListingCopy } from "@/lib/listings/host-claim-policy"
import { sanitizeText } from "@/lib/sanitize"
import { accessMethodForType, missingAccessDetails } from "@/lib/access/access-readiness"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const LOCKED_WHILE_BOOKED = new Set([
  "service_type",
  "location",
  "location_address",
  "location_city",
  "location_state",
  "lat",
  "lng",
  "cancellation_policy",
  "min_duration_override_minutes",
  "fixed_session_minutes",
  "session_type",
])

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // While bookings are upcoming, only the booking-sensitive fields in LOCKED_WHILE_BOOKED are
  // frozen (checked below). Everything else, including the door code, can change any time.

  const payload = (await req.json()) as Record<string, unknown>
  const updatePayload: Record<string, unknown> = { ...payload }
  if (typeof updatePayload.title === "string") {
    updatePayload.title = sanitizeText(updatePayload.title)
  }
  if (typeof updatePayload.description === "string") {
    updatePayload.description = sanitizeText(updatePayload.description)
  }
  if (typeof updatePayload.access_type === "string") {
    const normalized = updatePayload.access_type.trim().toLowerCase()
    if (normalized === "keypick" || normalized === "host_present") {
      updatePayload.access_type = "host_onsite"
    } else if (normalized === "smart_lock") {
      updatePayload.access_type = "code"
    } else if (["code", "lockbox", "host_onsite", "other"].includes(normalized)) {
      updatePayload.access_type = normalized
    } else {
      delete updatePayload.access_type
    }
  }
  if (typeof updatePayload.access_code_template === "string") {
    updatePayload.access_code_template = sanitizeText(updatePayload.access_code_template).slice(0, 20)
  }
  if (typeof updatePayload.access_code === "string") {
    updatePayload.access_code = sanitizeText(updatePayload.access_code).slice(0, 20)
  }
  if (typeof updatePayload.access_instructions === "string") {
    updatePayload.access_instructions = sanitizeText(updatePayload.access_instructions).slice(0, 500)
  }
  if (typeof updatePayload.onsite_contact_name === "string") {
    updatePayload.onsite_contact_name = sanitizeText(updatePayload.onsite_contact_name).slice(0, 120)
  }
  if (typeof updatePayload.onsite_contact_phone === "string") {
    updatePayload.onsite_contact_phone = sanitizeText(updatePayload.onsite_contact_phone).slice(0, 40)
  }
  if (Array.isArray(updatePayload.house_rules)) {
    updatePayload.house_rules = updatePayload.house_rules
      .filter((rule): rule is string => typeof rule === "string")
      .map((rule) => sanitizeText(rule))
      .filter((rule) => Boolean(rule))
  }
  if (typeof updatePayload.min_duration_override_minutes === "number") {
    updatePayload.min_duration_override_minutes = Math.max(
      30,
      Number(updatePayload.min_duration_override_minutes)
    )
  }
  if (typeof updatePayload.fixed_session_minutes === "number") {
    updatePayload.fixed_session_minutes = Math.max(30, Number(updatePayload.fixed_session_minutes))
  }
  // The column is `instant_book`. Older clients sent `is_instant_book`, which doesn't exist and was
  // silently dropped below, so unchecking Instant book "saved" without changing anything.
  if ("is_instant_book" in updatePayload) {
    if (!("instant_book" in updatePayload)) updatePayload.instant_book = Boolean(updatePayload.is_instant_book)
    delete updatePayload.is_instant_book
  }
  delete updatePayload.id
  delete updatePayload.host_id
  delete updatePayload.created_at
  delete updatePayload.updated_at
  delete updatePayload.is_active
  delete updatePayload.is_draft
  delete updatePayload.is_featured

  // While guests hold upcoming bookings, details those bookings depend on stay as they were booked:
  // where it is, what it is, the slot grid and the refund rules. Everything else applies to new
  // bookings only and can change any time.
  const lockedKeys = Object.keys(updatePayload).filter((key) => LOCKED_WHILE_BOOKED.has(key))
  if (lockedKeys.length) {
    const admin = createAdminClient()
    const [{ data: current }, { count: activeBookings }] = await Promise.all([
      admin
        .from("listings")
        .select(Array.from(LOCKED_WHILE_BOOKED).join(", "))
        .eq("id", id)
        .eq("host_id", user.id)
        .maybeSingle(),
      admin
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("listing_id", id)
        .in("status", ["pending_host", "pending", "confirmed"])
        .gte("session_date", marketDateString()),
    ])
    if (current && (activeBookings ?? 0) > 0) {
      const currentRow = current as unknown as Record<string, unknown>
      const changed = lockedKeys.filter(
        (key) => JSON.stringify(currentRow[key] ?? null) !== JSON.stringify(updatePayload[key] ?? null)
      )
      if (changed.length) {
        return NextResponse.json(
          {
            error:
              "This listing has upcoming bookings, so its location, sauna type, time slots and cancellation policy can't change. Create a new version to change them.",
            lockedFields: changed,
          },
          { status: 409 }
        )
      }
      // Unchanged values: nothing to write.
      for (const key of lockedKeys) delete updatePayload[key]
    }
  }

  // Door codes. access_code_template has no SELECT grant for signed-in sessions (it's private),
  // so read the current values with the admin client, scoped to this host's listing.
  let accessWarning: string | null = null
  // access_code isn't a listings column (codes live in access_code_template); older clients send it.
  delete updatePayload.access_code
  if ("access_code_type" in updatePayload && !["static", "dynamic"].includes(String(updatePayload.access_code_type))) {
    delete updatePayload.access_code_type
  }
  if ("access_type" in updatePayload || "access_code_template" in updatePayload || "access_code_type" in updatePayload) {
    const { data: currentAccess } = await createAdminClient()
      .from("listings")
      .select("is_active, access_type, access_code_template, access_code_type")
      .eq("id", id)
      .eq("host_id", user.id)
      .maybeSingle()
    const nextType = "access_type" in updatePayload ? updatePayload.access_type : currentAccess?.access_type
    const nextCode =
      "access_code_template" in updatePayload ? updatePayload.access_code_template : currentAccess?.access_code_template
    const nextCodeType = "access_code_type" in updatePayload ? updatePayload.access_code_type : currentAccess?.access_code_type
    const missing = missingAccessDetails({
      access_type: nextType,
      access_code_template: nextCode,
      access_code_type: nextCodeType,
    })
    if (missing && currentAccess?.is_active) {
      // Clearing the code (or going back to one standing code without one) on a live code-entry
      // listing would leave every guest without a way in.
      if ("access_code_template" in updatePayload || "access_code_type" in updatePayload) {
        return NextResponse.json({ error: missing }, { status: 400 })
      }
      // Switching to code entry before the code is saved is allowed (the editor saves the type
      // first), but the host is told the code is still needed.
      accessWarning = missing
    }
    // Keep the new-listing form's field in step with the editor's.
    if ("access_type" in updatePayload && typeof updatePayload.access_type === "string" && !("access_method" in updatePayload)) {
      updatePayload.access_method = accessMethodForType(updatePayload.access_type)
    }
  }

  if ("title" in updatePayload || "description" in updatePayload) {
    const { data: existingListing, error: existingListingError } = await supabase
      .from("listings")
      .select("title, description")
      .eq("id", id)
      .eq("host_id", user.id)
      .maybeSingle()

    if (existingListingError || !existingListing) {
      return NextResponse.json({ error: "Listing not found" }, { status: 404 })
    }

    const claimCheck = assertPublishableListingCopy({
      title:
        typeof updatePayload.title === "string"
          ? updatePayload.title
          : typeof existingListing.title === "string"
            ? existingListing.title
            : "",
      description:
        typeof updatePayload.description === "string"
          ? updatePayload.description
          : typeof existingListing.description === "string"
            ? existingListing.description
            : "",
    })
    if (!claimCheck.ok) {
      return NextResponse.json({ error: claimCheck.error }, { status: 400 })
    }
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    // Nothing left to write (for example every field was unknown and dropped): report success
    // instead of PostgREST's "Cannot coerce the result to a single JSON object".
    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json({ listing: { id }, ...(accessWarning ? { warning: accessWarning } : {}) })
    }
    const { data, error } = await supabase
      .from("listings")
      .update(updatePayload)
      .eq("id", id)
      .eq("host_id", user.id)
      .select("id")
      .single()

    if (!error && data) {
      const { data: updated } = await createAdminClient()
        .from("listings")
        .select("*")
        .eq("id", id)
        .eq("host_id", user.id)
        .maybeSingle()
      return NextResponse.json({ listing: updated ?? data, ...(accessWarning ? { warning: accessWarning } : {}) })
    }

    const message = error.message ?? ""
    const missingColumnMatch = message.match(/'([^']+)' column/i)
    const missingColumn = missingColumnMatch?.[1]
    if (!missingColumn || !(missingColumn in updatePayload)) {
      return NextResponse.json({ error: message || "Unable to update listing" }, { status: 500 })
    }
    console.warn("[listings/patch] Dropping unknown column from update", { listingId: id, column: missingColumn })
    delete updatePayload[missingColumn]
  }

  return NextResponse.json({ error: "Unable to update listing" }, { status: 500 })
}
