"use client"

import Link from "next/link"
import { useState } from "react"

import { REPORT_KIND_LABELS, type ReportKind } from "@/lib/trust/risk"
import { compressImageForUpload } from "@/lib/uploads/compress-image"

const KIND_ORDER: ReportKind[] = [
  "extra_guests",
  "over_capacity",
  "overstay",
  "damage",
  "no_show",
  "rule_violation",
  "unsafe_behavior",
  "other",
]

export function ReportProblemClient({
  bookingId,
  guestFirstName,
  bookedGuestCount,
  capacity,
  windowOpen,
  windowReason,
  windowExpired = false,
  deadline = null,
  listingTitle = "Your space",
  sessionLabel = "",
  alreadyReported,
}: {
  bookingId: string
  guestFirstName: string
  bookedGuestCount: number
  capacity: number | null
  windowOpen: boolean
  windowReason: string | null
  windowExpired?: boolean
  deadline?: string | null
  listingTitle?: string
  sessionLabel?: string
  alreadyReported: string[]
}) {
  const [kind, setKind] = useState<ReportKind | "">("")
  const [details, setDetails] = useState("")
  const [actualGuests, setActualGuests] = useState("")
  const [overstay, setOverstay] = useState("")
  const [damage, setDamage] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (!windowOpen) {
    const subject = `Problem with a guest visit: ${listingTitle}, ${sessionLabel}`
    const body = `Booking ID: ${bookingId}\n\nWhat happened:\n`
    const mailto = `mailto:hello@usethrml.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    return (
      <div className="rounded-2xl bg-white px-5 py-6 text-sm text-[#5C4D40] shadow-sm">
        {alreadyReported.length > 0 ? (
          <p className="mb-4 rounded-lg bg-[#FBF8F4] px-3 py-2 text-[#1A1410]">
            You already reported this visit. We&apos;re reviewing it and will email you if we need anything.
          </p>
        ) : null}
        {windowExpired ? (
          <>
            <h2 className="font-serif text-xl text-[#1A1410]">
              Reporting for this visit closed{deadline ? ` on ${deadline}` : ""}
            </h2>
            <p className="mt-2">
              Hosts can report a problem for 7 days after a session. If something still needs our attention, email us
              and we&apos;ll take a look. The booking details are filled in for you.
            </p>
          </>
        ) : (
          <p>{windowReason}</p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <a
            href={mailto}
            className="inline-flex items-center rounded-full bg-[#1A1410] px-4 py-2 text-sm font-medium text-white hover:bg-[#3A2E25]"
          >
            Email support
          </a>
          <Link href="/dashboard/listings" className="text-sm text-[#7A6A5D] underline-offset-2 hover:underline">
            Back to your bookings
          </Link>
        </div>
        <p className="mt-4 text-xs text-[#7A6A5D]">If anyone is hurt or in danger, call 911 first.</p>
      </div>
    )
  }

  if (done) {
    return (
      <div className="rounded-2xl bg-white px-5 py-8 text-center shadow-sm">
        <p className="text-3xl">✓</p>
        <h2 className="mt-2 font-serif text-2xl text-[#1A1410]">Thanks, we&apos;ve got it</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-[#7A6A5D]">
          We&apos;ll review your report, usually within a day, and follow up by email if we need more detail.
        </p>
        <Link href="/dashboard/listings" className="mt-6 inline-flex rounded-xl bg-[#1F1712] px-4 py-2.5 text-sm font-medium text-white">
          Back to My saunas
        </Link>
      </div>
    )
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!kind) {
      setError("Choose what happened.")
      return
    }
    setSubmitting(true)
    setError(null)
    const form = new FormData()
    form.set("kind", kind)
    form.set("details", details)
    if (actualGuests) form.set("actual_guest_count", actualGuests)
    if (overstay) form.set("overstay_minutes", overstay)
    if (damage) form.set("damage_estimate", damage)
    photos.slice(0, 5).forEach((file) => form.append("photos", file))
    try {
      const response = await fetch(`/api/bookings/${bookingId}/report`, { method: "POST", body: form })
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        setError(payload.error ?? "Couldn't send your report. Please try again.")
        return
      }
      setDone(true)
    } finally {
      setSubmitting(false)
    }
  }

  const needsCount = kind === "extra_guests" || kind === "over_capacity"
  const inputClass = "mt-1 w-full rounded-xl border border-[#D9CBB8] bg-white px-3 py-2 text-sm text-[#1A1410]"

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl bg-white px-5 py-6 shadow-sm">
      <fieldset>
        <legend className="text-sm font-medium text-[#1A1410]">What happened?</legend>
        <div className="mt-2 grid gap-2">
          {KIND_ORDER.map((value) => {
            const reported = alreadyReported.includes(value)
            return (
              <label
                key={value}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${
                  kind === value ? "border-[#C75B3A] bg-[#FDF3EC]" : "border-[#E4D8C8]"
                } ${reported ? "opacity-50" : "cursor-pointer"}`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={value}
                  disabled={reported}
                  checked={kind === value}
                  onChange={() => setKind(value)}
                />
                <span>
                  {REPORT_KIND_LABELS[value]}
                  {reported ? " (already reported)" : ""}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      {needsCount ? (
        <label className="block text-sm text-[#1A1410]">
          How many people came?
          <span className="block text-xs text-[#7A6A5D]">
            Booked for {bookedGuestCount}
            {capacity ? ` · your sauna holds ${capacity}` : ""}
          </span>
          <input type="number" min={1} max={50} value={actualGuests} onChange={(e) => setActualGuests(e.target.value)} className={inputClass} required />
        </label>
      ) : null}

      {kind === "overstay" ? (
        <label className="block text-sm text-[#1A1410]">
          About how many minutes past the end time?
          <input type="number" min={5} max={720} value={overstay} onChange={(e) => setOverstay(e.target.value)} className={inputClass} required />
        </label>
      ) : null}

      {kind === "damage" ? (
        <label className="block text-sm text-[#1A1410]">
          Rough repair or replacement cost, if you know it ($)
          <input type="number" min={0} max={100000} value={damage} onChange={(e) => setDamage(e.target.value)} className={inputClass} />
        </label>
      ) : null}

      <label className="block text-sm text-[#1A1410]">
        Describe what happened
        <span className="block text-xs text-[#7A6A5D]">
          Stick to what you saw: times, what {guestFirstName} said or did, and what you did about it.
        </span>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          rows={5}
          maxLength={2000}
          required
          minLength={20}
          className={inputClass}
        />
      </label>

      <label className="block text-sm text-[#1A1410]">
        Photos (optional, up to 5)
        <span className="block text-xs text-[#7A6A5D]">Especially helpful for damage. JPG, PNG, WebP or HEIC, under 10 MB each.</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          onChange={async (e) => {
            // Shrink phone photos so the upload stays under Vercel's 4.5 MB request limit.
            const picked = Array.from(e.target.files ?? []).slice(0, 5)
            setPhotos(await Promise.all(picked.map((file) => compressImageForUpload(file))))
          }}
          className="mt-1 block text-sm"
        />
      </label>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-[#1F1712] px-4 py-3 text-sm font-medium text-white disabled:opacity-60"
      >
        {submitting ? "Sending..." : "Send report"}
      </button>
    </form>
  )
}
