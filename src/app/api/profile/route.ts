import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { LEGAL_VERSIONS } from "@/lib/legal-config"
import { recordLegalAcceptance } from "@/lib/legal/record-acceptance"
import { buildFullName } from "@/lib/name-utils"
import { normalizeNotificationPreferences } from "@/lib/notification-preferences"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const updateSchema = z
  .object({
    first_name: z.string().trim().max(100).optional(),
    last_name: z.string().trim().max(100).optional(),
    full_name: z.string().trim().max(200).optional(),
    terms_accepted: z.boolean().optional(),
    terms_accepted_at: z.string().datetime().optional(),
    terms_version: z.string().trim().max(32).optional(),
    privacy_version: z.string().trim().max(32).optional(),
    waiver_accepted: z.boolean().optional(),
    newsletter_opted_in: z.boolean().optional(),
    newsletter_opted_in_at: z.string().datetime().optional(),
    offers_opted_in: z.boolean().optional(),
    product_updates_opted_in: z.boolean().optional(),
    notification_preferences: z.record(z.string(), z.boolean()).optional(),
  })
  .strict()

function hasAnyMarketingOptIn(preferences: Record<string, boolean>) {
  return Boolean(
    preferences.marketing_wellness_tips ||
      preferences.marketing_offers ||
      preferences.marketing_product_updates
  )
}

export async function PATCH(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid profile update payload." }, { status: 400 })
  const updates: Record<string, unknown> = { ...parsed.data }
  // Legacy fields some clients still send; these columns don't exist, and including them made the
  // whole update fail. The values live in notification_preferences.
  delete updates.offers_opted_in
  delete updates.product_updates_opted_in
  if (!Object.keys(updates).length) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 })
  }

  if (updates.notification_preferences) {
    let existingNotificationPreferences: Record<string, unknown> = {}

    const { data: existingById } = await supabase
      .from("profiles")
      .select("notification_preferences")
      .eq("id", user.id)
      .maybeSingle()
    if (existingById?.notification_preferences && typeof existingById.notification_preferences === "object") {
      existingNotificationPreferences = existingById.notification_preferences as Record<string, unknown>
    } else {
      const { data: existingByUserId, error: existingByUserIdError } = await supabase
        .from("profiles")
        .select("notification_preferences")
        .eq("user_id", user.id)
        .maybeSingle()
      const isMissingUserIdColumn = Boolean(
        existingByUserIdError?.message?.includes("column profiles.user_id does not exist")
      )
      if (!isMissingUserIdColumn && existingByUserId?.notification_preferences && typeof existingByUserId.notification_preferences === "object") {
        existingNotificationPreferences = existingByUserId.notification_preferences as Record<string, unknown>
      }
    }

    updates.notification_preferences = normalizeNotificationPreferences({
      ...existingNotificationPreferences,
      ...(updates.notification_preferences as Record<string, boolean>),
    })
  }

  if (updates.notification_preferences && updates.newsletter_opted_in === undefined) {
    updates.newsletter_opted_in = hasAnyMarketingOptIn(updates.notification_preferences as Record<string, boolean>)
  }

  if ("first_name" in updates || "last_name" in updates || "full_name" in updates) {
    let existingFirstName: string | null = null
    let existingLastName: string | null = null
    let existingFullName: string | null = null

    const { data: profileById } = await supabase
      .from("profiles")
      .select("first_name, last_name, full_name")
      .eq("id", user.id)
      .maybeSingle()

    if (profileById) {
      existingFirstName = typeof profileById.first_name === "string" ? profileById.first_name : null
      existingLastName = typeof profileById.last_name === "string" ? profileById.last_name : null
      existingFullName = typeof profileById.full_name === "string" ? profileById.full_name : null
    } else {
      const { data: profileByUserId, error: profileByUserIdError } = await supabase
        .from("profiles")
        .select("first_name, last_name, full_name")
        .eq("user_id", user.id)
        .maybeSingle()
      const isMissingUserIdColumn = Boolean(
        profileByUserIdError?.message?.includes("column profiles.user_id does not exist")
      )
      if (!isMissingUserIdColumn && profileByUserId) {
        existingFirstName = typeof profileByUserId.first_name === "string" ? profileByUserId.first_name : null
        existingLastName = typeof profileByUserId.last_name === "string" ? profileByUserId.last_name : null
        existingFullName = typeof profileByUserId.full_name === "string" ? profileByUserId.full_name : null
      }
    }

    const nextFirstName =
      "first_name" in updates ? String(updates.first_name ?? "").trim() || null : existingFirstName
    const nextLastName =
      "last_name" in updates ? String(updates.last_name ?? "").trim() || null : existingLastName
    const explicitFullName = "full_name" in updates ? String(updates.full_name ?? "").trim() : ""
    const syncedFullName = buildFullName(nextFirstName, nextLastName) || explicitFullName || existingFullName || "Member"
    updates.full_name = syncedFullName
    if ("first_name" in updates) {
      updates.first_name = nextFirstName
    }
    if ("last_name" in updates) {
      updates.last_name = nextLastName
    }
  }

  if (updates.terms_accepted === true) {
    const admin = createAdminClient()
    await recordLegalAcceptance({
      admin,
      userId: user.id,
      docType: "terms_of_service",
      version:
        typeof updates.terms_version === "string" ? updates.terms_version : LEGAL_VERSIONS.TERMS,
      headers: req.headers,
    })
    await recordLegalAcceptance({
      admin,
      userId: user.id,
      docType: "privacy_policy",
      version:
        typeof updates.privacy_version === "string" ? updates.privacy_version : LEGAL_VERSIONS.PRIVACY,
      headers: req.headers,
    })
    if (!updates.terms_version) updates.terms_version = LEGAL_VERSIONS.TERMS
  }

  // Accepted for back-compat with older clients, but these are not profiles columns:
  // privacy acceptance lives in legal_acceptances, and offer/product-update opt-ins live in
  // notification_preferences. Writing them made the whole update fail.
  for (const key of ["privacy_version", "waiver_accepted", "offers_opted_in", "product_updates_opted_in"]) {
    delete updates[key]
  }
  if (!Object.keys(updates).length) return NextResponse.json({ success: true })

  let updateError: { message: string } | null = null
  let hasPersistedChanges = false

  const { data: updatedRowsById, error: updateByIdError } = await supabase
    .from("profiles")
    .update(updates)
    .eq("id", user.id)
    .select("id")
  if (updateByIdError) {
    updateError = updateByIdError
  } else {
    hasPersistedChanges = Boolean(updatedRowsById?.length)
  }

  if (!updateError && !hasPersistedChanges) {
    const { data: updatedRowsByUserId, error: updateByUserIdError } = await supabase
      .from("profiles")
      .update(updates)
      .eq("user_id", user.id)
      .select("id")
    const isMissingUserIdColumn = Boolean(updateByUserIdError?.message?.includes("column profiles.user_id does not exist"))
    if (!isMissingUserIdColumn && updateByUserIdError) {
      updateError = updateByUserIdError
    } else if (!updateByUserIdError) {
      hasPersistedChanges = Boolean(updatedRowsByUserId?.length)
    }
  }

  if (!updateError && !hasPersistedChanges) {
    const { error: upsertError } = await supabase
      .from("profiles")
      .upsert({ id: user.id, ...updates }, { onConflict: "id" })
    if (upsertError) {
      updateError = upsertError
    } else {
      hasPersistedChanges = true
    }
  }

  if (updateError || !hasPersistedChanges) {
    return NextResponse.json({ error: updateError?.message ?? "Unable to update profile." }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
