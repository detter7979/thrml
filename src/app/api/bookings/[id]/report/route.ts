import { NextRequest, NextResponse } from "next/server"

import { restrictedResponseIfBanned } from "@/lib/account-restrictions"
import { sendAdminBookingReportEmail } from "@/lib/emails/booking-reports"
import { sanitizeText } from "@/lib/sanitize"
import { applyMemoryRateLimit, requestIp } from "@/lib/security"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { hostReportWindow } from "@/lib/trust/report-window"
import { REPORT_KIND_LABELS, type ReportKind } from "@/lib/trust/risk"

type Params = { id: string }

const KINDS = Object.keys(REPORT_KIND_LABELS) as ReportKind[]
const MAX_FILES = 5
const MAX_FILE_BYTES = 10 * 1024 * 1024
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"])

function intOrNull(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.trim() === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

async function loadHostBooking(bookingId: string, userId: string) {
  const admin = createAdminClient()
  const { data: booking } = await admin
    .from("bookings")
    .select("id, guest_id, host_id, listing_id, status, session_date, start_time, end_time, guest_count")
    .eq("id", bookingId)
    .maybeSingle()
  if (!booking || booking.host_id !== userId) return { admin, booking: null }
  return { admin, booking }
}

/** The host's existing reports on this booking. */
export async function GET(_req: NextRequest, { params }: { params: Promise<Params> }) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { admin, booking } = await loadHostBooking(id, user.id)
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 })

  const { data } = await admin
    .from("booking_reports")
    .select("id, kind, status, created_at")
    .eq("booking_id", id)
    .eq("reporter_id", user.id)
    .order("created_at", { ascending: false })
  return NextResponse.json({ reports: data ?? [] })
}

/**
 * A host reports a problem with a guest after (or during) a session: more people than booked,
 * over capacity, overstay, damage, no-show, rule breaking or unsafe behavior. The report goes
 * to an admin. It doesn't penalize the guest by itself and the guest isn't notified; an admin
 * reviews it and decides whether it counts as a strike.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<Params> }) {
  const { id } = await params
  const limit = await applyMemoryRateLimit({ key: `api:booking-report:${requestIp(req)}`, max: 10, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: "Too many reports. Please try again later." }, { status: 429 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const restricted = await restrictedResponseIfBanned(user.id)
  if (restricted) return restricted

  const { admin, booking } = await loadHostBooking(id, user.id)
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 })
  if (!["confirmed", "completed"].includes(String(booking.status))) {
    return NextResponse.json({ error: "Only confirmed bookings can be reported." }, { status: 409 })
  }

  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: "Invalid form" }, { status: 400 })

  const kind = String(form.get("kind") ?? "") as ReportKind
  if (!KINDS.includes(kind)) return NextResponse.json({ error: "Choose what happened." }, { status: 400 })

  const window = hostReportWindow(booking, kind)
  if (!window.open) return NextResponse.json({ error: window.reason }, { status: 409 })

  const details = sanitizeText(String(form.get("details") ?? "")).trim().slice(0, 2000)
  if (details.length < 20) {
    return NextResponse.json({ error: "Describe what happened in a sentence or two (at least 20 characters)." }, { status: 400 })
  }

  const bookedGuests = Number(booking.guest_count ?? 0) || null
  const actualGuests = intOrNull(form.get("actual_guest_count"))
  const overstayMinutes = intOrNull(form.get("overstay_minutes"))
  const damageEstimate = intOrNull(form.get("damage_estimate"))

  if (kind === "extra_guests" || kind === "over_capacity") {
    if (!actualGuests || actualGuests < 1 || actualGuests > 50) {
      return NextResponse.json({ error: "Enter how many people actually came." }, { status: 400 })
    }
    if (kind === "extra_guests" && bookedGuests && actualGuests <= bookedGuests) {
      return NextResponse.json({ error: `This booking was for ${bookedGuests}. Enter a higher number, or choose another reason.` }, { status: 400 })
    }
  }
  if (kind === "overstay" && (!overstayMinutes || overstayMinutes < 5 || overstayMinutes > 720)) {
    return NextResponse.json({ error: "Enter roughly how many minutes past the end time they stayed." }, { status: 400 })
  }

  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_FILES) return NextResponse.json({ error: `Attach up to ${MAX_FILES} photos.` }, { status: 400 })
  for (const file of files) {
    if (!IMAGE_TYPES.has(file.type)) return NextResponse.json({ error: "Photos must be JPG, PNG, WebP or HEIC." }, { status: 400 })
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "Each photo must be under 10 MB." }, { status: 400 })
  }

  const { data: report, error: insertError } = await admin
    .from("booking_reports")
    .insert({
      booking_id: booking.id,
      listing_id: booking.listing_id,
      reporter_id: user.id,
      reporter_role: "host",
      subject_user_id: booking.guest_id,
      kind,
      details,
      booked_guest_count: bookedGuests,
      actual_guest_count: actualGuests,
      overstay_minutes: kind === "overstay" ? overstayMinutes : null,
      damage_estimate: kind === "damage" ? damageEstimate : null,
    })
    .select("id")
    .single()

  if (insertError) {
    if (insertError.code === "23505") {
      return NextResponse.json({ error: "You've already reported this for this booking. We'll be in touch." }, { status: 409 })
    }
    return NextResponse.json({ error: "Couldn't save your report. Please try again." }, { status: 500 })
  }

  const paths: string[] = []
  for (const [index, file] of files.entries()) {
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5)
    const path = `${booking.id}/${report.id}/${Date.now()}-${index}.${ext}`
    const { error: uploadError } = await admin.storage
      .from("report-evidence")
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
    if (!uploadError) paths.push(path)
    else console.error("[booking-report] evidence upload failed", { reportId: report.id, message: uploadError.message })
  }
  if (paths.length) await admin.from("booking_reports").update({ evidence_paths: paths }).eq("id", report.id)

  await sendAdminBookingReportEmail({
    reportId: report.id,
    bookingId: booking.id,
    kindLabel: REPORT_KIND_LABELS[kind],
    details,
    photoCount: paths.length,
  }).catch((err) => console.error("[booking-report] admin email failed", err))

  return NextResponse.json({ success: true, reportId: report.id, photosSaved: paths.length })
}
