"use client"

import { type ReactNode, useEffect, useMemo, useState } from "react"
import { AnimatePresence, motion, useDragControls } from "framer-motion"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleOff,
  Clock,
  Copy,
  KeyRound,
  List,
  MapPin,
  Phone,
  Star,
  Timer,
  UserRound,
  Users,
} from "lucide-react"

import { BookingReviewDialog } from "@/components/booking/BookingReviewDialog"
import { CancelModal } from "@/components/booking/CancelModal"
import { RescheduleModal } from "@/components/booking/RescheduleModal"
import { RescheduleRequestBanner } from "@/components/booking/RescheduleRequestBanner"
import { BookingCardSkeleton } from "@/components/dashboard/dashboard-loading-skeletons"
import { Button } from "@/components/ui/button"
import { guestCompletedTabBooking } from "@/lib/booking-session"
import { resolveInstructions } from "@/lib/constants/access-types"
import { formatServiceType } from "@/lib/constants/service-types"
import { showServiceTypeTags } from "@/lib/launch-config"
import { DASHBOARD_PAGE } from "@/components/dashboard/page-width"

type BookingStatus = "pending" | "pending_host" | "confirmed" | "cancelled" | "completed" | "declined" | string
type ViewMode = "list" | "calendar"
type TabKey = "upcoming" | "completed" | "cancelled"

type BookingRecord = {
  id: string
  listing_id: string | null
  session_date: string | null
  start_time: string | null
  end_time: string | null
  duration_hours: number | null
  guest_count: number | null
  status: BookingStatus
  total_charged: number | null
  subtotal: number | null
  service_fee: number | null
  price_per_person: number | null
  access_code: string | null
  access_code_sent_at?: string | null
  conversation_id?: string | null
  refunded_amount?: number | null
  refunded_at?: string | null
  review_submitted?: boolean | null
  confirmation_deadline?: string | null
  host_decline_reason?: string | null
  pending_reschedule?: {
    id: string
    session_date: string
    start_time: string
    end_time: string
    reason: string | null
    expires_at: string
  } | null
  listings: {
    id: string
    title: string | null
    service_type: string | null
    sauna_type: string | null
    location: string | null
    location_address: string | null
    city: string | null
    state: string | null
    country: string | null
    lat: number | null
    lng: number | null
    photo_url: string | null
    access_type?: string | null
    access_instructions?: string | null
    access_code_send_timing?: string | null
    onsite_contact_name?: string | null
    onsite_contact_phone?: string | null
    house_rules?: string[]
    house_rules_note?: string | null
  } | null
  host: {
    id: string
    full_name: string | null
    avatar_url: string | null
  } | null
  review: {
    id: string
    rating: number
    comment: string | null
    created_at?: string | null
  } | null
}

function serviceName(serviceType: string | null) {
  const key = (serviceType ?? "sauna").toLowerCase()
  return formatServiceType(key)
}

function normalizedAccessType(value: string | null | undefined) {
  const key = (value ?? "code").trim().toLowerCase()
  if (key === "keypick" || key === "host_present") return "host_onsite"
  if (key === "smart_lock") return "code"
  if (key === "host_onsite" || key === "other" || key === "lockbox" || key === "code") return key
  return "code"
}

function formatDuration(hours: number | null) {
  const value = Number(hours ?? 0)
  if (!value) return "1 hr"
  return `${value} ${value === 1 ? "hr" : "hrs"}`
}

function parseSessionDate(date: string | null) {
  if (!date) return null
  const parsed = new Date(`${date}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function isToday(sessionDate: string | null) {
  const date = parseSessionDate(sessionDate)
  if (!date) return false
  const now = new Date()
  return date.toDateString() === now.toDateString()
}

function isCancellationOpen(booking: BookingRecord) {
  if (!booking.session_date || !booking.start_time) return { open: false, hoursRemaining: 0 }
  const startsAt = new Date(`${booking.session_date}T${booking.start_time}`)
  const deadline = new Date(startsAt.getTime() - 24 * 60 * 60 * 1000)
  const diffMs = deadline.getTime() - Date.now()
  return { open: diffMs > 0, hoursRemaining: Math.floor(diffMs / (1000 * 60 * 60)) }
}

function canRescheduleBooking(booking: BookingRecord) {
  if (booking.status !== "confirmed" && booking.status !== "pending_host") return false
  if (!booking.session_date || !booking.start_time) return false
  const startsAt = new Date(`${booking.session_date}T${booking.start_time}`)
  return startsAt.getTime() > Date.now()
}

function canLeaveGuestReview(booking: BookingRecord) {
  return guestCompletedTabBooking(booking) && !(booking.review || booking.review_submitted)
}

function formatCancellationWindow(hoursRemaining: number) {
  const totalHours = Math.max(0, Math.floor(hoursRemaining))
  const days = Math.floor(totalHours / 24)
  const hours = totalHours % 24

  if (days > 0 && hours > 0) {
    return `${days} ${days === 1 ? "day" : "days"} and ${hours} ${hours === 1 ? "hour" : "hours"}`
  }
  if (days > 0) {
    return `${days} ${days === 1 ? "day" : "days"}`
  }
  return `${hours} ${hours === 1 ? "hour" : "hours"}`
}

function getRefundSummary(booking: BookingRecord) {
  const amount = Number(booking.refunded_amount ?? 0)
  if (amount > 0 && booking.refunded_at) {
    return `Refunded $${amount.toFixed(0)} on ${new Date(booking.refunded_at).toLocaleDateString()}`
  }
  return "No refund issued"
}

function formatDateTime(booking: BookingRecord) {
  if (!booking.session_date) return "Date TBD"
  const date = new Date(`${booking.session_date}T12:00:00`)
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date)
  const start = booking.start_time
    ? new Date(`${booking.session_date}T${booking.start_time}`).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "TBD"
  const end = booking.end_time
    ? new Date(`${booking.session_date}T${booking.end_time}`).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "TBD"
  return `${dateLabel} · ${start}–${end}`
}

function statusPill(status: BookingStatus) {
  if (status === "confirmed" || status === "completed") {
    return "bg-emerald-100 text-emerald-700"
  }
  if (status === "pending_host") return "bg-amber-100 text-amber-800"
  if (status === "pending") return "bg-amber-100 text-amber-700"
  if (status === "declined") return "bg-rose-100 text-rose-700"
  if (status === "cancelled") return "bg-zinc-200 text-zinc-700"
  return "bg-zinc-100 text-zinc-700"
}

function formatDeadline(value: string | null | undefined) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed)
}

function serviceTypePill(serviceType: string | null) {
  const base = "rounded-full px-3 py-1 text-xs"
  const key = (serviceType ?? "sauna").toLowerCase()
  if (key === "cold_plunge") return `${base} bg-sky-100 text-sky-700`
  if (key === "infrared") return `${base} bg-rose-100 text-rose-700`
  if (key === "float_tank") return `${base} bg-indigo-100 text-indigo-700`
  if (key === "hot_tub") return `${base} bg-[#F3ECE3] text-[#6D5E51]`
  return `${base} bg-[#FDEBDD] text-[#8B3A20]`
}

function downloadIcs(booking: BookingRecord) {
  if (!booking.session_date || !booking.start_time || !booking.end_time) return
  const start = new Date(`${booking.session_date}T${booking.start_time}`)
  const end = new Date(`${booking.session_date}T${booking.end_time}`)
  const toIcs = (value: Date) =>
    value.toISOString().replace(/[-:]/g, "").replace(".000", "")
  const title = booking.listings?.title ?? "thrml session"
  const description = `Booking ${booking.id}`
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//thrml//Bookings//EN",
    "BEGIN:VEVENT",
    `UID:${booking.id}@thrml`,
    `DTSTAMP:${toIcs(new Date())}`,
    `DTSTART:${toIcs(start)}`,
    `DTEND:${toIcs(end)}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${description}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n")

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `thrml-booking-${booking.id}.ics`
  anchor.click()
  URL.revokeObjectURL(url)
}

function bookingIcsDataUri(booking: BookingRecord) {
  if (!booking.session_date || !booking.start_time || !booking.end_time) return null
  const start = new Date(`${booking.session_date}T${booking.start_time}`)
  const end = new Date(`${booking.session_date}T${booking.end_time}`)
  const toIcs = (value: Date) =>
    value.toISOString().replace(/[-:]/g, "").replace(".000", "")
  const title = booking.listings?.title ?? "thrml session"
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `DTSTART:${toIcs(start)}`,
    `DTEND:${toIcs(end)}`,
    `SUMMARY:${title}`,
    "DESCRIPTION:Thermal booking",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n")
  return `data:text/calendar;charset=utf8,${encodeURIComponent(ics)}`
}

function mapsLinkFor(address: string) {
  if (typeof navigator === "undefined") {
    return `https://maps.google.com/?q=${encodeURIComponent(address)}`
  }
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  return isIOS
    ? `maps://maps.apple.com/?q=${encodeURIComponent(address)}`
    : `https://maps.google.com/?q=${encodeURIComponent(address)}`
}

function getAccessReleaseState(booking: BookingRecord) {
  if (!booking.session_date || !booking.start_time) {
    return {
      released: true,
      minutesUntilRelease: 0,
      hoursUntilRelease: 0,
    }
  }
  const sessionStart = new Date(`${booking.session_date}T${booking.start_time}`)
  if (Number.isNaN(sessionStart.getTime())) {
    return {
      released: true,
      minutesUntilRelease: 0,
      hoursUntilRelease: 0,
    }
  }
  const twoHoursBefore = new Date(sessionStart.getTime() - 2 * 60 * 60 * 1000)
  const now = new Date()
  const released = now >= twoHoursBefore
  const minutesUntilRelease = Math.max(
    0,
    Math.ceil((twoHoursBefore.getTime() - now.getTime()) / (1000 * 60))
  )
  return {
    released,
    minutesUntilRelease,
    hoursUntilRelease: Math.ceil(minutesUntilRelease / 60),
  }
}

function BookingDetailSheet({
  isOpen,
  onClose,
  children,
}: {
  isOpen: boolean
  onClose: () => void
  children: ReactNode
}) {
  const dragControls = useDragControls()

  return (
    <AnimatePresence>
      {isOpen ? (
        <>
          <motion.div
            className="fixed inset-0 z-40 bg-black/30"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="fixed inset-x-0 bottom-0 z-50 flex h-[75vh] max-h-[75vh] flex-col rounded-t-[24px] bg-white shadow-xl"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.3 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 150 || info.velocity.y > 500) {
                onClose()
              }
            }}
          >
            <div
              className="flex shrink-0 cursor-grab justify-center pt-3 pb-2 active:cursor-grabbing"
              onPointerDown={(event) => dragControls.start(event)}
            >
              <div className="h-1 w-10 rounded-full bg-[#E5DDD6]" />
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
              {children}
            </div>
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  )
}

export function DashboardBookingsClient({ userRole = "guest" }: { userRole?: "guest" | "host" }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewMode] = useState<ViewMode>("list")
  const [activeTab, setActiveTab] = useState<TabKey>("upcoming")
  const [bookings, setBookings] = useState<BookingRecord[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [mobileOpenId, setMobileOpenId] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [openingConversationId, setOpeningConversationId] = useState<string | null>(null)
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [houseRulesExpandedByBooking, setHouseRulesExpandedByBooking] = useState<Record<string, boolean>>({})
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [reviewDialogBooking, setReviewDialogBooking] = useState<BookingRecord | null>(null)
  const [reviewDialogInitialStars, setReviewDialogInitialStars] = useState(0)

  function openReviewDialog(booking: BookingRecord, initialStars: number) {
    if (!booking.listing_id) return
    setReviewDialogBooking(booking)
    setReviewDialogInitialStars(initialStars)
    setReviewDialogOpen(true)
  }

  async function loadBookings() {
    setLoading(true)
    setLoadError(null)
    try {
      const response = await fetch("/api/bookings", { cache: "no-store" })
      if (response.status === 401) {
        window.location.href = "/login"
        return
      }
      const payload = (await response.json()) as { bookings?: BookingRecord[]; error?: string }
      if (!response.ok) {
        setBookings([])
        setLoadError(payload.error ?? "Unable to load bookings right now.")
        return
      }
      setBookings(payload.bookings ?? [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBookings()
  }, [])

  useEffect(() => {
    const toast = searchParams.get("toast")
    if (!toast) return
    setToastMessage(toast)
    const timeout = window.setTimeout(() => setToastMessage(null), 2800)
    return () => window.clearTimeout(timeout)
  }, [searchParams])

  useEffect(() => {
    if (typeof window === "undefined") return
    const media = window.matchMedia("(max-width: 767px)")
    const sync = () => setIsMobile(media.matches)
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [])

  const grouped = useMemo(() => {
    const now = new Date()
    const upcoming: BookingRecord[] = []
    const completed: BookingRecord[] = []
    const cancelled: BookingRecord[] = []

    for (const booking of bookings) {
      if (booking.status === "cancelled" || booking.status === "declined") {
        cancelled.push(booking)
        continue
      }
      if (guestCompletedTabBooking(booking, now)) {
        completed.push(booking)
        continue
      }
      upcoming.push(booking)
    }

    upcoming.sort((a, b) => (a.session_date ?? "").localeCompare(b.session_date ?? ""))
    completed.sort((a, b) => (b.session_date ?? "").localeCompare(a.session_date ?? ""))
    cancelled.sort((a, b) => (b.session_date ?? "").localeCompare(a.session_date ?? ""))

    return { upcoming, completed, cancelled }
  }, [bookings])

  const counts = {
    upcoming: grouped.upcoming.length,
    completed: grouped.completed.length,
    cancelled: grouped.cancelled.length,
  }

  const visible = activeTab === "upcoming" ? grouped.upcoming : activeTab === "completed" ? grouped.completed : grouped.cancelled

  async function cancelBooking(bookingId: string, reason?: string) {
    const response = await fetch(`/api/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancelled_by: userRole, reason }),
    })
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    if (!response.ok) {
      throw new Error(payload.error ?? "Unable to cancel booking")
    }
    await loadBookings()
  }

  async function copyAccessCode(bookingId: string, accessCode: string) {
    try {
      await navigator.clipboard.writeText(accessCode)
      setCopiedBookingId(bookingId)
      window.setTimeout(() => {
        setCopiedBookingId((current) => (current === bookingId ? null : current))
      }, 1600)
    } catch {
      setCopiedBookingId(null)
    }
  }

  async function handleMessageHost(booking: BookingRecord) {
    if (openingConversationId) return
    setOpeningConversationId(booking.id)
    try {
      const response = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      })
      if (!response.ok) return
      const payload = (await response.json()) as { conversation?: { id?: string } }
      const conversationId = payload.conversation?.id
      if (conversationId) {
        router.push(`/dashboard/messages/${conversationId}`)
      }
    } finally {
      setOpeningConversationId(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F3EE] text-[#1A1410]">
      <div className={DASHBOARD_PAGE.wide}>
        <header className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="hidden md:block">
            <h1 className="font-serif text-4xl">Your Rituals</h1>
            <p className="mt-2 text-sm text-[#6C5B4F]">
              {counts.upcoming} upcoming · {counts.completed} completed
            </p>
          </div>
          <div className="inline-flex rounded-full bg-white p-1 shadow-[0_4px_20px_rgba(26,20,16,0.08)]">
            <button
              onClick={() => setViewMode("list")}
              className={`rounded-full px-4 py-2 text-sm ${viewMode === "list" ? "bg-[#F3E8DE] text-[#C75B3A]" : "text-[#6C5B4F]"}`}
            >
              <List className="mr-1 inline size-4" />
              List view
            </button>
            <button
              onClick={() => setViewMode("calendar")}
              className={`rounded-full px-4 py-2 text-sm ${viewMode === "calendar" ? "bg-[#F3E8DE] text-[#C75B3A]" : "text-[#6C5B4F]"}`}
            >
              <Calendar className="mr-1 inline size-4" />
              Calendar view
            </button>
          </div>
        </header>

        <div className="sticky top-0 z-10 mb-6 border-b border-[#E6DDD3] bg-[#F7F3EE]/95 backdrop-blur">
          <nav className="flex gap-6 overflow-x-auto pt-1">
            {(["upcoming", "completed", "cancelled"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`relative pb-3 text-sm capitalize transition-colors ${
                  activeTab === tab ? "text-[#1A1410]" : "text-[#7C6B5E]"
                }`}
              >
                {tab}
                <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs">{counts[tab]}</span>
                {activeTab === tab ? <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-[#C75B3A]" /> : null}
              </button>
            ))}
          </nav>
        </div>

        {viewMode === "calendar" ? (
          <div className="rounded-3xl bg-white p-10 text-center shadow-[0_8px_30px_rgba(26,20,16,0.06)]">
            <CalendarDays className="mx-auto mb-3 size-7 text-[#C75B3A]" />
            <p className="font-serif text-2xl">Calendar view</p>
            <p className="mt-1 text-sm text-[#7C6B5E]">Coming soon</p>
          </div>
        ) : null}

        {viewMode === "list" ? (
          <section className="space-y-4 transition-all duration-200">
            {loadError ? (
              <div className="rounded-3xl border border-[#FDE68A] bg-[#FFFBEB] p-5 text-sm text-[#92400E]">
                {loadError}
              </div>
            ) : null}
            {loading ? (
              <>
                <BookingCardSkeleton />
                <BookingCardSkeleton />
                <BookingCardSkeleton />
              </>
            ) : visible.length === 0 ? (
              <div className="rounded-2xl bg-white p-10 text-center">
                {activeTab === "upcoming" ? (
                  <CalendarDays className="mx-auto size-12 text-[#D4CCC2]" />
                ) : activeTab === "completed" ? (
                  <CheckCircle2 className="mx-auto size-12 text-[#D4CCC2]" />
                ) : (
                  <CircleOff className="mx-auto size-12 text-[#D4CCC2]" />
                )}
                <p className="mt-4 font-serif text-xl text-[#2E241D]">
                  {activeTab === "upcoming"
                    ? "No upcoming sessions"
                    : activeTab === "completed"
                      ? "No past sessions yet"
                      : "No cancelled bookings"}
                </p>
                <p className="mt-1 text-sm text-[#6D5E51]">
                  {activeTab === "upcoming"
                    ? "Time to book your next ritual"
                    : activeTab === "completed"
                      ? "Completed bookings will appear here"
                      : "You're all set"}
                </p>
                {activeTab !== "cancelled" ? (
                  <Link href="/explore" className="mt-5 inline-flex text-sm font-medium text-[#C75B3A]">
                    Explore services →
                  </Link>
                ) : null}
              </div>
            ) : (
              visible.map((booking) => {
                const location =
                  booking.listings?.location ??
                  [booking.listings?.city, booking.listings?.state, booking.listings?.country].filter(Boolean).join(", ") ??
                  "Location shared after booking"
                const cancellation = isCancellationOpen(booking)
                const canShowAddress =
                  booking.status !== "pending" &&
                  booking.status !== "pending_host" &&
                  booking.status !== "cancelled" &&
                  booking.status !== "declined"
                const accessType = normalizedAccessType(booking.listings?.access_type ?? "code")
                const showAccessDetails = booking.status === "confirmed"
                const releaseState = getAccessReleaseState(booking)
                const confirmationDeadlineLabel =
                  booking.status === "pending_host" ? formatDeadline(booking.confirmation_deadline ?? null) : null
                const total = Number(booking.total_charged ?? 0)
                const subtotal = Number(booking.subtotal ?? total / 1.12)
                const serviceFee = Number(booking.service_fee ?? total - subtotal)

                return (
                  <article
                    key={booking.id}
                    className={`rounded-3xl bg-white p-4 shadow-[0_8px_30px_rgba(26,20,16,0.06)] md:p-5 ${
                      booking.status === "cancelled" ? "opacity-75 grayscale-[0.15]" : ""
                    }`}
                  >
                    <div className="grid gap-4 md:grid-cols-[190px_1fr_210px]">
                      <ListingLink
                        listingId={booking.listing_id}
                        label={booking.listings?.title ?? "listing"}
                        className="group block h-40 overflow-hidden rounded-2xl md:h-32"
                      >
                        {booking.listings?.photo_url ? (
                          <img
                            src={booking.listings.photo_url}
                            alt={booking.listings?.title ?? "Booking photo"}
                            className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                              activeTab === "completed" ? "saturate-50 opacity-80" : ""
                            }`}
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center bg-gradient-to-br from-[#F1E5D8] to-[#ECD8C7]">
                            <p className="font-serif text-lg text-[#8A7769]">thrml</p>
                          </div>
                        )}
                      </ListingLink>

                      <div className="space-y-1.5">
                        <div className="flex items-start gap-2">
                          <h3 className="flex-1 font-serif text-[20px] leading-tight">
                            <ListingLink
                              listingId={booking.listing_id}
                              className="underline-offset-4 hover:text-[#C75B3A] hover:underline"
                            >
                              {booking.listings?.title ?? "thrml session"}
                            </ListingLink>
                          </h3>
                          {showServiceTypeTags() ? (
                            <span className={`${serviceTypePill(booking.listings?.service_type ?? null)} shrink-0 md:hidden`}>
                              {serviceName(booking.listings?.service_type ?? null)}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm text-[#7C6B5E]">with {booking.host?.full_name ?? "thrml host"}</p>
                        <p className="text-sm font-semibold">{formatDateTime(booking)}</p>
                        {booking.status === "pending_host" && confirmationDeadlineLabel ? (
                          <p className="text-xs text-amber-700">Host must respond by {confirmationDeadlineLabel}</p>
                        ) : null}
                        <p className="text-sm text-[#5E4E42]">
                          {booking.guest_count ?? 1} guests · {formatDuration(booking.duration_hours)}
                        </p>
                        <p className="flex items-center gap-1 text-sm text-[#6C5B4F]">
                          <MapPin className="size-3.5" />
                          {location}
                        </p>
                        {booking.pending_reschedule && activeTab === "upcoming" ? (
                          <div className="pt-2" onClick={(event) => event.stopPropagation()}>
                            <RescheduleRequestBanner
                              bookingId={booking.id}
                              request={booking.pending_reschedule}
                              viewer="guest"
                              onChanged={loadBookings}
                            />
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-col items-start gap-2 md:h-full md:items-end">
                        {showServiceTypeTags() ? (
                          <span className={`${serviceTypePill(booking.listings?.service_type ?? null)} hidden shrink-0 md:inline-flex`}>
                            {serviceName(booking.listings?.service_type ?? null)}
                          </span>
                        ) : null}
                        {isToday(booking.session_date) ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FDEBDD] px-2 py-0.5 text-xs text-[#8B3A20]">
                            <span className="size-1.5 animate-pulse rounded-full bg-[#C75B3A]" />
                            Today
                          </span>
                        ) : null}

                        {activeTab === "completed" ? (
                          <>
                            {booking.review || booking.review_submitted ? (
                              <div className="text-right">
                                <p className="text-xs text-[#8A796B]">You rated this ★{Math.max(1, booking.review?.rating ?? 0)}</p>
                              </div>
                            ) : canLeaveGuestReview(booking) ? (
                              <div className="space-y-1">
                                <p className="text-[14px] text-[#8B7A6D]">How was your session?</p>
                                <p className="text-[11px] text-[#A8988A]">Tap a star to rate and add an optional note.</p>
                                <div className="flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <button
                                      key={star}
                                      type="button"
                                      aria-label={`Rate ${star} stars`}
                                      onClick={() => openReviewDialog(booking, star)}
                                      className="rounded-sm text-[#CDBFB0] transition-colors hover:text-[#F5A76C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A76C]/40"
                                    >
                                      <Star className="size-6" />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                            <Link
                              href={`/listings/${booking.listing_id ?? ""}`}
                              className="rounded-xl bg-[#C75B3A] px-3 py-2 text-sm text-white"
                            >
                              Book again
                            </Link>
                          </>
                        ) : activeTab === "cancelled" ? (
                          <>
                            <p className="text-sm text-emerald-700/80">{getRefundSummary(booking)}</p>
                            <Link
                              href={`/explore?service_type=${booking.listings?.service_type ?? "sauna"}`}
                              className="rounded-xl bg-[#EFE7DE] px-3 py-2 text-sm text-[#5E4E42]"
                            >
                              Find similar
                            </Link>
                          </>
                        ) : (
                          <>
                            <div className="md:mt-auto">
                              <Button
                                onClick={() => {
                                  if (isMobile) {
                                    setMobileOpenId(booking.id)
                                    return
                                  }
                                  setExpandedId((prev) => (prev === booking.id ? null : booking.id))
                                }}
                                className="rounded-xl bg-[#C75B3A] text-white hover:bg-[#b44f31]"
                              >
                                View details
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {activeTab === "upcoming" && expandedId === booking.id ? (
                      <div className="mt-4 hidden grid-cols-1 gap-4 rounded-2xl bg-[#FBF8F4] p-4 md:grid md:grid-cols-2">
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-3">
                            <img
                              src={booking.host?.avatar_url ?? "/placeholder-avatar.png"}
                              alt={booking.host?.full_name ?? "Host"}
                              className="size-10 rounded-full bg-[#EEE7DE] object-cover"
                            />
                            <div>
                              <p className="text-sm font-medium">{booking.host?.full_name ?? "thrml host"}</p>
                              <button
                                type="button"
                                className="text-xs text-[#6C5B4F] underline disabled:no-underline"
                                onClick={() => void handleMessageHost(booking)}
                                disabled={openingConversationId === booking.id}
                              >
                                {openingConversationId === booking.id ? "Opening chat..." : "Message host"}
                              </button>
                            </div>
                          </div>
                          <div>
                            <p className="text-xs uppercase text-[#8A7769]">Address</p>
                            <p className="text-sm">
                              {canShowAddress
                                ? booking.listings?.location_address ?? booking.listings?.location ?? "Address unavailable"
                                : "Address unlocks after payment is confirmed."}
                            </p>
                          </div>
                          <div className="space-y-0.5 pt-2">
                            <p className={`text-sm leading-snug ${cancellation.open ? "text-emerald-700" : "text-rose-700/80"}`}>
                              {cancellation.open
                                ? `Free cancellation for ~${formatCancellationWindow(cancellation.hoursRemaining)}`
                                : "Non-refundable"}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              {canRescheduleBooking(booking) ? (
                                <RescheduleModal
                                  bookingId={booking.id}
                                  listingTitle={booking.listings?.title ?? "Session"}
                                  currentSessionDate={booking.session_date}
                                  currentStartTime={booking.start_time}
                                  currentEndTime={booking.end_time}
                                  userRole={userRole}
                                  onRescheduled={loadBookings}
                                />
                              ) : null}
                              <CancelModal
                                booking={{
                                  id: booking.id,
                                  session_date: booking.session_date,
                                  start_time: booking.start_time,
                                  end_time: booking.end_time,
                                  listing_title: booking.listings?.title ?? null,
                                  service_fee: booking.service_fee,
                                }}
                                userRole={userRole}
                                onConfirm={({ reason }) => cancelBooking(booking.id, reason)}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="rounded-xl bg-white p-3">
                            {showAccessDetails ? (
                              <div className="mb-3 rounded-lg border border-[#E9DFD3] bg-[#FCFAF7] p-3">
                                {(accessType === "code" || accessType === "lockbox") && !releaseState.released ? (
                                  <div className="rounded-lg bg-neutral-100 p-3">
                                    <p className="text-xs uppercase tracking-wide text-neutral-500">Access code</p>
                                    <p className="mt-1 text-sm font-medium text-neutral-800">
                                      Releases 2 hours before your session
                                    </p>
                                    <p className="text-xs text-neutral-500">
                                      {releaseState.minutesUntilRelease > 60
                                        ? `Available in ${releaseState.hoursUntilRelease} hour${
                                            releaseState.hoursUntilRelease === 1 ? "" : "s"
                                          }`
                                        : `Available in ${releaseState.minutesUntilRelease} minutes`}
                                    </p>
                                  </div>
                                ) : null}
                                {(accessType === "code" || accessType === "lockbox") && releaseState.released ? (
                                  <>
                                    <p className="text-xs uppercase tracking-wide text-[#8A7769]">
                                      {accessType === "code" ? "Keypad code" : "Lockbox code"}
                                    </p>
                                    <div className="mt-2 rounded-lg bg-[#F5EFE9] p-3">
                                      <div className="mt-1 flex items-center justify-between gap-2">
                                        <p
                                          className="text-lg tracking-[0.15em] text-[#5D4D41]"
                                          style={{ fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace' }}
                                        >
                                          {booking.access_code ?? "Code will be shared shortly"}
                                        </p>
                                        {booking.access_code ? (
                                          <button
                                            type="button"
                                            onClick={() => void copyAccessCode(booking.id, booking.access_code as string)}
                                            className="inline-flex items-center gap-1 rounded-md border border-[#E8BE9A] bg-[#FFF9F3] px-2 py-1 text-xs text-[#C75B3A] hover:bg-[#FFF1E5]"
                                          >
                                            {copiedBookingId === booking.id ? (
                                              <>
                                                <Check className="size-3.5" />
                                                Copied!
                                              </>
                                            ) : (
                                              <>
                                                <Copy className="size-3.5" />
                                                Copy
                                              </>
                                            )}
                                          </button>
                                        ) : null}
                                      </div>
                                    </div>
                                  </>
                                ) : null}
                                {accessType === "host_onsite" ? (
                                  <div className="rounded-lg bg-neutral-100 p-3">
                                    <p className="flex items-start gap-2 text-sm font-medium text-neutral-800">
                                      <UserRound className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                      Your host will meet you on arrival
                                    </p>
                                    {booking.listings?.access_instructions ? (
                                      <p className="mt-1 text-xs text-neutral-500">{booking.listings.access_instructions}</p>
                                    ) : null}
                                    {booking.listings?.onsite_contact_name && booking.listings?.onsite_contact_phone ? (
                                      <p className="mt-2 flex items-center gap-2 text-xs text-neutral-500">
                                        <Phone className="size-3.5 shrink-0 text-[#A8988A]" />
                                        {booking.listings.onsite_contact_name} · {booking.listings.onsite_contact_phone}
                                      </p>
                                    ) : null}
                                  </div>
                                ) : null}
                                {accessType === "other" ? (
                                  <div className="rounded-lg bg-neutral-100 p-3">
                                    <p className="text-xs uppercase tracking-wide text-neutral-500">Entry instructions</p>
                                    <p className="mt-1 text-sm text-neutral-700">
                                      {booking.listings?.access_instructions ||
                                        "Your host will provide entry details before your session."}
                                    </p>
                                  </div>
                                ) : null}
                                {(accessType === "code" || accessType === "lockbox") && booking.listings?.access_instructions ? (
                                  <>
                                    <p className="mt-2 text-xs uppercase tracking-wide text-[#8A7769]">Entry instructions</p>
                                    <p className="mt-1 text-sm text-[#5E4E42]">
                                      {resolveInstructions(booking.listings?.access_instructions ?? "", {
                                        code: booking.access_code ?? "",
                                        date: booking.session_date
                                          ? new Date(`${booking.session_date}T12:00:00`).toLocaleDateString(undefined, {
                                              month: "long",
                                              day: "numeric",
                                              year: "numeric",
                                            })
                                          : "",
                                        time:
                                          booking.session_date && booking.start_time
                                            ? new Date(`${booking.session_date}T${booking.start_time}`).toLocaleTimeString([], {
                                                hour: "numeric",
                                                minute: "2-digit",
                                              })
                                            : "",
                                        guestName: "there",
                                        duration: formatDuration(booking.duration_hours),
                                      })}
                                    </p>
                                  </>
                                ) : null}
                                <div className="mt-2 border-t border-dashed pt-2 text-xs">
                                  <p className="text-[#6C5B4F]">Having trouble getting in?</p>
                                  {booking.conversation_id ? (
                                    <Link className="text-[#C75B3A] underline" href={`/dashboard/messages/${booking.conversation_id}`}>
                                      Message {booking.host?.full_name?.split(" ")[0] ?? "host"} →
                                    </Link>
                                  ) : null}
                                </div>
                              </div>
                            ) : null}
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm">${Number(booking.price_per_person ?? 0).toFixed(0)} × {booking.guest_count ?? 1} guests × {booking.duration_hours ?? 1}h</p>
                                <p className="text-sm text-[#6C5B4F]">Subtotal: ${subtotal.toFixed(0)}</p>
                                <p className="text-sm text-[#6C5B4F]">Service fee: ${serviceFee.toFixed(0)}</p>
                                <p className="mt-2 border-t border-dashed pt-2 text-sm font-semibold">Total: ${total.toFixed(0)}</p>
                              </div>
                              <span className={`shrink-0 rounded-full px-3 py-1 text-xs capitalize ${statusPill(booking.status)}`}>
                                {booking.status === "completed"
                                  ? "Confirmed"
                                  : booking.status === "pending_host"
                                    ? "Awaiting host"
                                    : booking.status}
                              </span>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <Button variant="outline" onClick={() => downloadIcs(booking)}>
                              Add to Calendar
                            </Button>
                            {booking.status === "pending_host" ? (
                              <Button
                                variant="outline"
                                className="border-rose-200 text-rose-700 hover:bg-rose-50"
                                onClick={() => void cancelBooking(booking.id, "guest_cancelled_request")}
                              >
                                Cancel request
                              </Button>
                            ) : null}
                            <Button
                              variant="outline"
                              onClick={() =>
                                window.open(
                                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                                    // The street address is exact; public lat/lng are snapped to ~400 m for privacy.
                                    booking.listings?.location_address ||
                                      `${booking.listings?.lat ?? ""},${booking.listings?.lng ?? ""}`
                                  )}`,
                                  "_blank"
                                )
                              }
                            >
                              Get directions
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {activeTab === "upcoming" ? (
                      <BookingDetailSheet
                        isOpen={mobileOpenId === booking.id}
                        onClose={() => setMobileOpenId(null)}
                      >
                          <div className="pb-2 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-[18px] font-semibold">
                                  {booking.listings?.title ?? "thrml session"}
                                </p>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  {showServiceTypeTags() ? (
                                    <span className={serviceTypePill(booking.listings?.service_type ?? null)}>
                                      {serviceName(booking.listings?.service_type ?? null)}
                                    </span>
                                  ) : null}
                                  <span className={`rounded-full px-2.5 py-1 text-xs capitalize ${statusPill(booking.status)}`}>
                                    {booking.status}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <section className="mt-3 space-y-2.5 text-sm text-[#5E4E42]">
                              <p className="flex items-start gap-2">
                                <CalendarDays className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                <span>
                                  <span className="text-[#7C6B5E]">Date</span>
                                  {" · "}
                                  {booking.session_date
                                    ? new Date(`${booking.session_date}T12:00:00`).toLocaleDateString(undefined, {
                                        weekday: "long",
                                        month: "long",
                                        day: "numeric",
                                        year: "numeric",
                                      })
                                    : "TBD"}
                                </span>
                              </p>
                              <p className="flex items-start gap-2">
                                <Clock className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                <span>
                                  <span className="text-[#7C6B5E]">Time</span>
                                  {" · "}
                                  {formatDateTime(booking).split(" · ")[1] ?? "TBD"}
                                </span>
                              </p>
                              <p className="flex items-start gap-2">
                                <Users className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                <span>
                                  <span className="text-[#7C6B5E]">Guests</span>
                                  {" · "}
                                  {booking.guest_count ?? 1} person{Number(booking.guest_count ?? 1) === 1 ? "" : "s"}
                                </span>
                              </p>
                              <p className="flex items-start gap-2">
                                <Timer className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                <span>
                                  <span className="text-[#7C6B5E]">Duration</span>
                                  {" · "}
                                  {Math.round(Number(booking.duration_hours ?? 1) * 60)} minutes
                                </span>
                              </p>
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section className="space-y-2 text-sm text-[#5E4E42]">
                              <p className="flex items-start gap-2">
                                <MapPin className="mt-0.5 size-4 shrink-0 text-[#A8988A]" />
                                <span>
                                  {canShowAddress
                                    ? booking.listings?.location_address ?? booking.listings?.location ?? "Location unavailable"
                                    : [booking.listings?.city, booking.listings?.state].filter(Boolean).join(", ") ||
                                      "Location shared after confirmation"}
                                </span>
                              </p>
                              {booking.status === "confirmed" ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const destination =
                                      booking.listings?.location_address ??
                                      booking.listings?.location ??
                                      [booking.listings?.city, booking.listings?.state].filter(Boolean).join(", ")
                                    if (!destination) return
                                    window.open(mapsLinkFor(destination), "_blank")
                                  }}
                                  className="text-sm font-medium text-[#8B4513] underline"
                                >
                                  Get directions →
                                </button>
                              ) : null}
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section>
                              {bookingIcsDataUri(booking) ? (
                                <a
                                  href={bookingIcsDataUri(booking) ?? undefined}
                                  download="thermal-booking.ics"
                                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5DDD6] px-3 py-2 text-sm font-medium text-[#5E4E42]"
                                >
                                  <Calendar className="size-4 text-[#A8988A]" />
                                  Add to calendar
                                </a>
                              ) : (
                                <Button variant="outline" onClick={() => downloadIcs(booking)} className="gap-2">
                                  <Calendar className="size-4 text-[#A8988A]" />
                                  Add to calendar
                                </Button>
                              )}
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section className="space-y-2">
                              <p className="flex items-center gap-2 font-medium text-[#1A1410]">
                                <KeyRound className="size-4 text-[#A8988A]" />
                                Access details
                              </p>
                              {showAccessDetails ? (
                                <>
                                  {(accessType === "code" || accessType === "lockbox") && !releaseState.released ? (
                                    <p className="text-[#6A5848]">
                                      Access code releases 2 hours before your session (
                                      {releaseState.minutesUntilRelease > 60
                                        ? `${releaseState.hoursUntilRelease}h`
                                        : `${releaseState.minutesUntilRelease}m`}{" "}
                                      remaining).
                                    </p>
                                  ) : null}
                                  {(accessType === "code" || accessType === "lockbox") && releaseState.released ? (
                                    <div className="rounded-lg border border-[#E9DFD3] bg-[#FCFAF7] p-3">
                                      <div className="flex items-center justify-between gap-2">
                                        <p
                                          className="text-lg tracking-[0.15em] text-[#5D4D41]"
                                          style={{ fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace' }}
                                        >
                                          {booking.access_code ?? "Code will be shared shortly"}
                                        </p>
                                        {booking.access_code ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              booking.access_code
                                                ? void copyAccessCode(booking.id, booking.access_code)
                                                : undefined
                                            }
                                            className="inline-flex items-center gap-1 rounded-md border border-[#E8BE9A] bg-[#FFF9F3] px-2 py-1 text-xs text-[#C75B3A]"
                                          >
                                            {copiedBookingId === booking.id ? "Copied!" : "Copy"}
                                          </button>
                                        ) : null}
                                      </div>
                                      {booking.listings?.access_instructions ? (
                                        <p className="mt-2 text-sm leading-relaxed text-[#5E4E42]">
                                          {resolveInstructions(booking.listings?.access_instructions ?? "", {
                                            code: booking.access_code ?? "",
                                            date: booking.session_date ?? "",
                                            time: booking.start_time ?? "",
                                            guestName: "there",
                                            duration: formatDuration(booking.duration_hours),
                                          })}
                                        </p>
                                      ) : null}
                                    </div>
                                  ) : null}
                                  {accessType === "host_onsite" ? (
                                    <p className="text-[#6A5848]">
                                      Your host will meet you on arrival.
                                      {booking.listings?.onsite_contact_name && booking.listings?.onsite_contact_phone
                                        ? ` Reach ${booking.listings.onsite_contact_name} at ${booking.listings.onsite_contact_phone}.`
                                        : ""}
                                    </p>
                                  ) : null}
                                  {accessType === "other" ? (
                                    <p className="text-[#6A5848]">
                                      {booking.listings?.access_instructions ||
                                        "Your host will provide entry details before your session."}
                                    </p>
                                  ) : null}
                                </>
                              ) : null}
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section className="space-y-1">
                              <p>Subtotal: ${subtotal.toFixed(0)}</p>
                              <p>Service fee: ${serviceFee.toFixed(0)}</p>
                              <p className="border-t border-dashed pt-2 font-semibold">Total: ${total.toFixed(0)}</p>
                              <p className="text-[#6D5E51]">Payment method: Not available</p>
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section>
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 text-sm font-medium"
                                onClick={() =>
                                  setHouseRulesExpandedByBooking((current) => ({
                                    ...current,
                                    [booking.id]: !current[booking.id],
                                  }))
                                }
                              >
                                House rules
                                {houseRulesExpandedByBooking[booking.id] ? (
                                  <ChevronUp className="size-4" />
                                ) : (
                                  <ChevronDown className="size-4" />
                                )}
                              </button>
                              {houseRulesExpandedByBooking[booking.id] ? (
                                <div className="mt-2 space-y-3 text-sm leading-relaxed text-[#6D5E51]">
                                  <ul className="list-disc space-y-1.5 pl-5 marker:text-[#C75B3A]">
                                    {(booking.listings?.house_rules ?? []).map((rule, ruleIndex) => (
                                      <li key={ruleIndex}>{rule}</li>
                                    ))}
                                  </ul>
                                  {booking.listings?.house_rules_note ? (
                                    <p className="whitespace-pre-line">{booking.listings.house_rules_note}</p>
                                  ) : null}
                                </div>
                              ) : null}
                            </section>
                            <div className="my-4 border-t border-[#F0E8E0]" />
                            <section>
                              <p className="text-sm text-[#6D5E51]">
                                Cancellation policy: {cancellation.open ? "Standard · Free cancellation until 24h before session" : "Standard · Non-refundable window"}
                              </p>
                            </section>
                            <div className="mt-4 space-y-3 border-t border-[#F0E8E0] pt-3">
                              {canRescheduleBooking(booking) ? (
                                <RescheduleModal
                                  bookingId={booking.id}
                                  listingTitle={booking.listings?.title ?? "Session"}
                                  currentSessionDate={booking.session_date}
                                  currentStartTime={booking.start_time}
                                  currentEndTime={booking.end_time}
                                  userRole={userRole}
                                  onRescheduled={loadBookings}
                                  trigger={
                                    <Button
                                      type="button"
                                      variant="outline"
                                      className="w-full rounded-xl border-[#E2D8CC] bg-white"
                                    >
                                      Reschedule
                                    </Button>
                                  }
                                />
                              ) : null}
                              {cancellation.open ? (
                                <div className="flex items-center gap-1 text-xs text-[#7A6A5D]">
                                  <span>Need to cancel?</span>
                                  <CancelModal
                                    booking={{
                                      id: booking.id,
                                      session_date: booking.session_date,
                                      start_time: booking.start_time,
                                      end_time: booking.end_time,
                                      listing_title: booking.listings?.title ?? null,
                                      service_fee: booking.service_fee,
                                    }}
                                    userRole={userRole}
                                    onConfirm={({ reason }) => cancelBooking(booking.id, reason)}
                                  />
                                </div>
                              ) : null}
                              {canLeaveGuestReview(booking) ? (
                                <Button
                                  type="button"
                                  className="w-full bg-[#C75B3A] text-white hover:bg-[#b44f31]"
                                  onClick={() => openReviewDialog(booking, 0)}
                                >
                                  Leave a review
                                </Button>
                              ) : null}
                            </div>
                          </div>
                      </BookingDetailSheet>
                    ) : null}

                  </article>
                )
              })
            )}
          </section>
        ) : null}
      </div>
      {reviewDialogBooking?.listing_id ? (
        <BookingReviewDialog
          open={reviewDialogOpen}
          onOpenChange={setReviewDialogOpen}
          bookingId={reviewDialogBooking.id}
          listingId={reviewDialogBooking.listing_id}
          listingTitle={reviewDialogBooking.listings?.title ?? ""}
          initialStars={reviewDialogInitialStars}
          onSuccess={({ reviewId, rating, comment }) => {
            const id = reviewDialogBooking.id
            setBookings((prev) =>
              prev.map((b) =>
                b.id === id
                  ? {
                      ...b,
                      status: "completed",
                      review_submitted: true,
                      review: {
                        id: reviewId,
                        rating,
                        comment,
                        created_at: new Date().toISOString(),
                      },
                    }
                  : b
              )
            )
            setToastMessage("Your review was posted. Thank you!")
          }}
        />
      ) : null}
      {toastMessage ? (
        <div className="fixed right-4 bottom-4 z-50 rounded-xl border border-[#ECDCCF] bg-white px-4 py-3 text-sm text-[#5E4E42] shadow-lg">
          {toastMessage}
        </div>
      ) : null}
    </div>
  )
}

/** Links a booking card's photo or title to its listing; plain content when the listing is unknown. */
function ListingLink({
  listingId,
  label,
  className,
  children,
}: {
  listingId: string | null | undefined
  label?: string
  className?: string
  children: ReactNode
}) {
  if (!listingId) return <div className={className}>{children}</div>
  return (
    <Link href={`/listings/${listingId}`} aria-label={label ? `View ${label}` : undefined} className={className}>
      {children}
    </Link>
  )
}
