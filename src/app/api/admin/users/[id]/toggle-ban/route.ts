import { NextResponse } from "next/server"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { sendAccountRestrictedEmail, sendAccountRestoredEmail } from "@/lib/emails/account-restriction"
import { marketDateString } from "@/lib/session-time"

/** ~100 years — effectively permanent for Supabase Auth ban_duration. */
const PERMANENT_BAN_DURATION = "876000h"
const MIN_REASON_LENGTH = 10

/**
 * Ban or unban a user. Bans are always a person's decision: nothing in thrml bans anyone
 * automatically. A ban needs a written reason, is logged, tells the user how to appeal, pauses
 * their listings and holds their unpaid payouts. It does not cancel bookings: the admin gets the
 * list of upcoming bookings to handle by hand, so a mistaken ban doesn't strand a guest or host.
 * Unbanning restores listings and releases the holds the ban created.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  if (id === user.id) {
    return NextResponse.json({ error: "You cannot ban your own account." }, { status: 400 })
  }

  const body = (await request.json().catch(() => ({}))) as { reason?: unknown; notifyUser?: unknown }
  const reason = typeof body.reason === "string" ? body.reason.trim() : ""
  const notifyUser = body.notifyUser !== false

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, full_name, is_admin, is_banned, ban_reason")
    .eq("id", id)
    .maybeSingle()
  if (profileError) return NextResponse.json({ error: profileError.message }, { status: 500 })
  if (!profile) return NextResponse.json({ error: "User not found" }, { status: 404 })

  const nextIsBanned = !Boolean(profile.is_banned)

  if (nextIsBanned && profile.is_admin) {
    return NextResponse.json({ error: "Remove admin access before banning this user." }, { status: 400 })
  }
  if (nextIsBanned && reason.length < MIN_REASON_LENGTH) {
    return NextResponse.json(
      { error: `Add a reason for the ban (at least ${MIN_REASON_LENGTH} characters). It's kept in the audit log.` },
      { status: 400 }
    )
  }

  const nowIso = new Date().toISOString()
  const { error: updateError } = await admin
    .from("profiles")
    .update(
      nextIsBanned
        ? { is_banned: true, banned_at: nowIso, ban_reason: reason, banned_by: user.id, unbanned_at: null }
        : { is_banned: false, unbanned_at: nowIso }
    )
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  const { error: authError } = await admin.auth.admin.updateUserById(id, {
    ban_duration: nextIsBanned ? PERMANENT_BAN_DURATION : "none",
  })
  if (authError) {
    await admin.from("profiles").update({ is_banned: Boolean(profile.is_banned) }).eq("id", id)
    return NextResponse.json({ error: authError.message }, { status: 500 })
  }

  let listingsChanged = 0
  let payoutsChanged = 0
  if (nextIsBanned) {
    const { data: paused } = await admin
      .from("listings")
      .update({ is_active: false, deactivated_at: nowIso, deactivated_reason: "host_banned" })
      .eq("host_id", id)
      .eq("is_active", true)
      .select("id")
    listingsChanged = paused?.length ?? 0

    const { data: held } = await admin
      .from("bookings")
      .update({ payout_status: "held", payout_hold_reason: "host_banned" })
      .eq("host_id", id)
      .in("payout_status", ["pending", "failed"])
      .select("id")
    payoutsChanged = held?.length ?? 0
  } else {
    const { data: restored } = await admin
      .from("listings")
      .update({ is_active: true, deactivated_at: null, deactivated_reason: null })
      .eq("host_id", id)
      .eq("deactivated_reason", "host_banned")
      .select("id")
    listingsChanged = restored?.length ?? 0

    const { data: released } = await admin
      .from("bookings")
      .update({ payout_status: "pending", payout_hold_reason: null })
      .eq("host_id", id)
      .eq("payout_status", "held")
      .eq("payout_hold_reason", "host_banned")
      .select("id")
    payoutsChanged = released?.length ?? 0
  }

  // Upcoming bookings stay as they are; the admin decides what to do with each one.
  const today = marketDateString()
  const { data: upcoming } = await admin
    .from("bookings")
    .select("id, session_date, start_time, status, guest_id, host_id")
    .or(`guest_id.eq.${id},host_id.eq.${id}`)
    .in("status", ["pending", "pending_host", "confirmed"])
    .gte("session_date", today)
    .order("session_date", { ascending: true })

  let emailed = false
  if (notifyUser) {
    const { data: authUser } = await admin.auth.admin.getUserById(id)
    const email = authUser.user?.email
    if (email) {
      const result = nextIsBanned
        ? await sendAccountRestrictedEmail({ to: email, userId: id, fullName: profile.full_name })
        : await sendAccountRestoredEmail({ to: email, userId: id, fullName: profile.full_name })
      emailed = Boolean(result.sent)
    }
  }

  await logAdminAction(admin, {
    adminId: user.id,
    action: "toggle_ban",
    targetType: "user",
    targetId: id,
    details: {
      is_banned: nextIsBanned,
      reason: nextIsBanned ? reason : null,
      previous_reason: nextIsBanned ? null : profile.ban_reason ?? null,
      unban_note: nextIsBanned ? null : reason || null,
      listings_changed: listingsChanged,
      payouts_changed: payoutsChanged,
      upcoming_booking_ids: (upcoming ?? []).map((b) => b.id),
      user_notified: emailed,
    },
  })

  return NextResponse.json({
    success: true,
    is_banned: nextIsBanned,
    listingsChanged,
    payoutsChanged,
    userNotified: emailed,
    upcomingBookings: upcoming ?? [],
  })
}
