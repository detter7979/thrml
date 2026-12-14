import * as Sentry from "@sentry/nextjs"
import { NextResponse } from "next/server"

import { requireAdminApi } from "@/lib/admin-guard"
import { reportError } from "@/lib/monitoring/report-error"
import { SENTRY_DSN } from "@/lib/monitoring/sentry-options"

/** Admin-only: send a deliberate test error to Sentry so the alert email can be checked end to end. */
export async function POST() {
  const { error, user } = await requireAdminApi()
  if (error) return error

  if (!SENTRY_DSN) {
    return NextResponse.json(
      { ok: false, error: "Sentry isn't configured yet. Add NEXT_PUBLIC_SENTRY_DSN in Vercel and redeploy." },
      { status: 400 }
    )
  }

  const sentAt = new Date().toISOString()
  reportError(new Error(`thrml Sentry test error (${sentAt})`), "admin-test", { triggeredBy: user?.id ?? null })
  const delivered = await Sentry.flush(5000)
  return NextResponse.json({ ok: delivered, sentAt })
}
