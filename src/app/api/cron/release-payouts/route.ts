import { NextRequest, NextResponse } from "next/server"

import { releaseDuePayouts } from "@/lib/payouts/host-payouts"
import { stripe } from "@/lib/stripe"
import { createAdminClient } from "@/lib/supabase/admin"
import { reportError } from "@/lib/monitoring/report-error"

export const maxDuration = 60

/** Daily: transfer each host's share once their session ended 24h+ ago with no open issue. */
export async function GET(request: NextRequest) {
  const supplied =
    request.headers.get("x-cron-secret") ??
    request.headers.get("cron_secret") ??
    request.headers.get("authorization")?.replace("Bearer ", "")
  if (!process.env.CRON_SECRET || supplied !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const summary = await releaseDuePayouts(createAdminClient(), stripe)
    console.log("[cron/release-payouts]", summary)
    return NextResponse.json({ ok: true, ...summary })
  } catch (error) {
    console.error("[cron/release-payouts] failed", error)
    reportError(error, "payouts")
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}
