import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { renderThrmlEmailPair } from "@/lib/emails/render-layout"
import { resolveResendFrom, sendEmail } from "@/lib/emails/send"
import { formatSessionDate } from "@/lib/reviews"
import { REPORT_KIND_LABELS, type ReportKind } from "@/lib/trust/risk"

const payloadSchema = z.object({
  status: z.enum(["upheld", "dismissed", "open"]),
  note: z.string().trim().max(1000).optional(),
})

/** Uphold (counts as a strike), dismiss (doesn't count), or reopen a host's report. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  const parsed = payloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  const { status, note } = parsed.data
  if (status === "upheld" && (!note || note.length < 5)) {
    return NextResponse.json({ error: "Add a short note on why you're upholding it." }, { status: 400 })
  }

  const { data: before } = await admin.from("booking_reports").select("id, status, subject_user_id, reporter_id, booking_id, listing_id, kind, reporter_notified_at")
    .eq("id", id)
    .maybeSingle()
  if (!before) return NextResponse.json({ error: "Report not found" }, { status: 404 })

  const resolved = status !== "open"
  const { error: updateError } = await admin
    .from("booking_reports")
    .update({
      status,
      admin_note: note ?? null,
      resolved_by: resolved ? user.id : null,
      resolved_at: resolved ? new Date().toISOString() : null,
    })
    .eq("id", id)
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

  await logAdminAction(admin, {
    adminId: user.id,
    action: "report_resolve",
    targetType: "booking_report",
    targetId: id,
    details: { status, previous_status: before.status, subject_user_id: before.subject_user_id, note: note ?? null },
  })

  // Tell the host who reported it, once, on the first decision. Details of what happens to the
  // guest's account stay private; the guest isn't told who reported them.
  let reporterNotified = false
  if (resolved && !before.reporter_notified_at && before.reporter_id) {
    reporterNotified = await notifyReporter(admin, {
      reportId: id,
      reporterId: before.reporter_id as string,
      bookingId: before.booking_id as string,
      listingId: (before.listing_id as string | null) ?? null,
      kind: before.kind as ReportKind,
      upheld: status === "upheld",
    })
  }

  return NextResponse.json({ success: true, status, reporterNotified })
}

async function notifyReporter(
  admin: NonNullable<Awaited<ReturnType<typeof requireAdminApi>>["admin"]>,
  args: { reportId: string; reporterId: string; bookingId: string; listingId: string | null; kind: ReportKind; upheld: boolean }
): Promise<boolean> {
  try {
    const [{ data: authUser }, { data: profile }, { data: booking }, { data: listing }] = await Promise.all([
      admin.auth.admin.getUserById(args.reporterId),
      admin.from("profiles").select("full_name").eq("id", args.reporterId).maybeSingle(),
      admin.from("bookings").select("session_date").eq("id", args.bookingId).maybeSingle(),
      args.listingId
        ? admin.from("listings").select("title").eq("id", args.listingId).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    const to = authUser.user?.email
    if (!to) return false
    const firstName = String(profile?.full_name ?? "").trim().split(/\s+/)[0] || "there"
    const visit = `the ${formatSessionDate((booking?.session_date as string | null) ?? null)} visit${
      listing?.title ? ` at ${listing.title}` : ""
    }`
    const what = REPORT_KIND_LABELS[args.kind] ? ` (${REPORT_KIND_LABELS[args.kind]})` : ""
    const paragraphs = args.upheld
      ? [
          `Thanks for your report about ${visit}${what}. We reviewed it and took action under our guest rules.`,
          "To protect everyone's privacy, we don't share the details of what happens to another person's account. The guest isn't told who reported them.",
          "If anything else comes up, report it from My listings or reply to this email.",
        ]
      : [
          `Thanks for your report about ${visit}${what}. We reviewed it and didn't take action this time.`,
          "That usually means we couldn't confirm what happened from the details we had. If something else comes up, report it from My listings with photos if you can, or reply to this email.",
        ]
    const { html, text } = await renderThrmlEmailPair({
      preview: "We reviewed your report",
      kicker: "Host report",
      title: "We reviewed your report",
      greeting: `Hi ${firstName},`,
      paragraphs,
    })
    const sent = await sendEmail({
      from: resolveResendFrom(),
      to,
      subject: "We reviewed your report",
      html,
      text,
      userId: args.reporterId,
      replyTo: "thrml support <hello@usethrml.com>",
    })
    if (sent.sent) {
      await admin.from("booking_reports").update({ reporter_notified_at: new Date().toISOString() }).eq("id", args.reportId)
    }
    return sent.sent
  } catch (error) {
    console.error("[booking-reports] reporter notify failed", error)
    return false
  }
}
