import { NextRequest, NextResponse } from "next/server"

import { processGuestLifecycle } from "@/lib/emails/guest-lifecycle"
import { processHostLifecycle, processHostProgressUpdates } from "@/lib/emails/host-lifecycle"
import { processSupportFollowUps } from "@/lib/emails/support-followups"

export const maxDuration = 300

function authGuard(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  const supplied =
    req.headers.get("x-cron-secret") ??
    req.headers.get("cron_secret") ??
    req.headers.get("authorization")?.replace("Bearer ", "")
  return Boolean(secret && supplied === secret)
}

export async function GET(req: NextRequest) {
  if (!authGuard(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // Order matters for the one-automated-email-per-day rule (nudgedRecently): the dated
  // founding-host update goes first, then host and guest lifecycle see it and wait a day.
  // Support follow-ups are replies to open tickets and run alongside.
  const supportPromise = Promise.allSettled([processSupportFollowUps()])
  const [progressResult] = await Promise.allSettled([processHostProgressUpdates()])
  const [hostResult] = await Promise.allSettled([processHostLifecycle()])
  const [guestResult] = await Promise.allSettled([processGuestLifecycle()])
  const [supportResult] = await supportPromise

  return NextResponse.json({
    ok: true,
    host_lifecycle: hostResult.status === "fulfilled" ? hostResult.value : { error: String(hostResult.reason) },
    guest_lifecycle: guestResult.status === "fulfilled" ? guestResult.value : { error: String(guestResult.reason) },
    host_progress_updates:
      progressResult.status === "fulfilled" ? progressResult.value : { error: String(progressResult.reason) },
    support_followups:
      supportResult.status === "fulfilled" ? supportResult.value : { error: String(supportResult.reason) },
  })
}
