import { redirect } from "next/navigation"

import { formatSessionDate } from "@/lib/reviews"
import { createAdminClient } from "@/lib/supabase/admin"
import { PUBLIC_PROFILE_NAME_AVATAR_COLUMNS, PUBLIC_PROFILES_TABLE } from "@/lib/supabase/public-profiles"
import { createClient } from "@/lib/supabase/server"
import { hostReportWindow } from "@/lib/trust/report-window"

import { ReportProblemClient } from "./report-problem-client"

export const metadata = { robots: { index: false, follow: false }, title: "Report a problem | thrml" }

export default async function ReportProblemPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect(`/login?next=/report/${bookingId}`)

  const admin = createAdminClient()
  const { data: booking } = await admin
    .from("bookings")
    .select("id, guest_id, host_id, listing_id, status, session_date, start_time, end_time, guest_count")
    .eq("id", bookingId)
    .maybeSingle()

  // Guests report problems through Support, which also handles refunds.
  if (booking && booking.guest_id === user.id) redirect(`/support?booking=${bookingId}`)
  if (!booking || booking.host_id !== user.id || !["confirmed", "completed"].includes(String(booking.status))) {
    redirect(`/dashboard/listings?toast=${encodeURIComponent("This booking can't be reported")}`)
  }

  const [{ data: listing }, { data: guest }, { data: existing }] = await Promise.all([
    admin.from("listings").select("title, capacity").eq("id", booking.listing_id).maybeSingle(),
    admin.from(PUBLIC_PROFILES_TABLE).select(PUBLIC_PROFILE_NAME_AVATAR_COLUMNS).eq("id", booking.guest_id).maybeSingle(),
    admin.from("booking_reports").select("kind, status").eq("booking_id", bookingId).eq("reporter_id", user.id),
  ])

  const window = hostReportWindow(booking, null)
  const guestFirstName = String(guest?.full_name ?? "the guest").split(" ")[0]

  return (
    <div className="min-h-screen bg-[#F7F3EE] px-4 py-8 md:px-8">
      <div className="mx-auto max-w-[600px] space-y-6">
        <header className="rounded-2xl bg-white px-5 py-6 shadow-[0_6px_30px_rgba(26,20,16,0.08)]">
          <h1 className="font-serif text-[26px] leading-tight text-[#1A1410]">Report a problem</h1>
          <p className="mt-2 text-sm text-[#7A6A5D]">
            {listing?.title ?? "Your space"} · {formatSessionDate(booking.session_date ?? null)} · booked for{" "}
            {booking.guest_count ?? 1} {Number(booking.guest_count ?? 1) === 1 ? "person" : "people"} by {guestFirstName}
          </p>
          <p className="mt-3 text-sm text-[#5C4D40]">
            Tell us what happened. A person at thrml reviews every report before anything happens to the guest&apos;s
            account. The guest isn&apos;t notified automatically. If anyone is hurt or in danger, call 911 first.
          </p>
        </header>
        <ReportProblemClient
          bookingId={bookingId}
          guestFirstName={guestFirstName}
          bookedGuestCount={Number(booking.guest_count ?? 1)}
          capacity={typeof listing?.capacity === "number" ? listing.capacity : null}
          windowOpen={window.open}
          windowReason={window.reason ?? null}
          alreadyReported={(existing ?? []).map((r) => r.kind as string)}
        />
      </div>
    </div>
  )
}
