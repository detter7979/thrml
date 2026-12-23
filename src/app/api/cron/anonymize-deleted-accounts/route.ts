import { NextRequest, NextResponse } from "next/server"

import { CLOSURE_GRACE_DAYS, hasOpenBusiness } from "@/lib/account/closure"
import { createAdminClient } from "@/lib/supabase/admin"

const ANONYMIZED_EMAIL_DOMAIN = "deleted.usethrml.com"

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const supplied =
    req.headers.get("cron_secret") ??
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace("Bearer ", "")

  if (!secret || supplied !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const admin = createAdminClient()
  const cutoff = new Date(Date.now() - CLOSURE_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString()

  const { data: profiles, error } = await admin
    .from("profiles")
    .select("id, deletion_requested_at")
    .not("deletion_requested_at", "is", null)
    .lte("deletion_requested_at", cutoff)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let anonymized = 0
  let waiting = 0
  for (const row of profiles ?? []) {
    const userId = row.id as string

    // Erasing now would strand a booked guest or an unpaid host, so try again tomorrow.
    try {
      if (await hasOpenBusiness(admin, userId)) {
        waiting += 1
        continue
      }
    } catch (e) {
      console.error("[cron/anonymize-deleted-accounts] booking check failed", userId, e)
      continue
    }

    const placeholderEmail = `deleted+${userId.slice(0, 8)}@${ANONYMIZED_EMAIL_DOMAIN}`

    const { data: erased, error: profileError } = await admin
      .from("profiles")
      .update({
        full_name: "Deleted User",
        first_name: null,
        last_name: null,
        phone: null,
        avatar_url: null,
        is_deleted: true,
        deletion_requested_at: null,
      })
      .eq("id", userId)
      // Skips anyone who reopened their account since the list was read.
      .lte("deletion_requested_at", cutoff)
      .select("id")

    if (profileError) {
      console.error("[cron/anonymize-deleted-accounts] profile update failed", userId, profileError.message)
      continue
    }
    if (!erased?.length) continue

    const { error: authError } = await admin.auth.admin.updateUserById(userId, {
      email: placeholderEmail,
      user_metadata: { full_name: "Deleted User" },
    })

    if (authError) {
      console.error("[cron/anonymize-deleted-accounts] auth update failed", userId, authError.message)
    }

    anonymized += 1
  }

  return NextResponse.json({ ok: true, anonymized, waiting })
}
