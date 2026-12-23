"use client"

import type { ComponentType, FormEvent } from "react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Turnstile } from "@marsidev/react-turnstile"
import type { TurnstileInstance } from "@marsidev/react-turnstile"
import Link from "next/link"
import {
  AlertTriangle,
  CalendarX,
  CheckCircle2,
  ChevronDown,
  DollarSign,
  KeyRound,
  Loader2,
  Paperclip,
  ShieldAlert,
  UserCog,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { SUPPORT_SUBJECTS, SUPPORT_TOPIC_OPTIONS, supportResponseTime, type SupportPriority } from "@/lib/support"
import { createClient } from "@/lib/supabase/client"
import { compressImageForUpload } from "@/lib/uploads/compress-image"
import { cn } from "@/lib/utils"

type HelpTile = {
  label: string
  href: string
  icon: ComponentType<{ className?: string }>
}

type GuideItem = {
  question: string
  answer: string
}

type GuideCategory = {
  id: string
  title: string
  items: GuideItem[]
}

type FormState = {
  name: string
  email: string
  subject: string
  bookingId: string
  message: string
}

type BookingOption = {
  id: string
  title: string
  sessionDate: string | null
  status: string | null
}

/** Bookings that never happened (or were never paid) can't be the subject of a safety report. */
const NOT_A_SESSION_STATUSES = new Set(["cancelled", "declined", "expired", "pending", "pending_host", "payment_failed"])

const BOOKING_STATUS_LABEL: Record<string, string> = {
  confirmed: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
  declined: "Declined",
  expired: "Expired",
  pending: "Unpaid",
  pending_host: "Awaiting host",
}

type FormErrors = Partial<Record<keyof FormState, string>>

type SubmissionResult = {
  ticketNumber: string
  email: string
  responseTime: string
}

const SUPPORT_CONTACT_EMAIL = "hello@usethrml.com"
const NO_BOOKING_VALUE = "__none__"
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!

const HELP_TILES: HelpTile[] = [
  { label: "I can't access the space", href: "#access", icon: KeyRound },
  { label: "I need to cancel my booking", href: "#bookings", icon: CalendarX },
  { label: "I haven't received my payout", href: "#payouts", icon: DollarSign },
  { label: "There's an issue with the space", href: "#spaces", icon: AlertTriangle },
  { label: "I need to report a safety concern", href: "#safety", icon: ShieldAlert },
  { label: "My account has a problem", href: "#account", icon: UserCog },
]

const GUIDE_CATEGORIES: GuideCategory[] = [
  {
    id: "access",
    title: "Access & Entry Issues",
    items: [
      {
        question: "I can't get into the space",
        answer:
          "Check the \"How to get in\" email and your booking in the dashboard for the code or instructions your host uses, and confirm you're at the right address. If you have a door code, try copying it from the email rather than typing it from memory.\n\nIf you still can't get in, message your host from the booking. If you haven't reached them within 10 minutes of your start time, send us a request below under Access & Entry, or email hello@usethrml.com with the listing name and session time.",
      },
      {
        question: "I can't find the entrance to the space",
        answer:
          "Your booking shows the full address once it's confirmed, and the \"How to get in\" email has the host's directions. If anything is unclear, message your host before you leave home.",
      },
      {
        question: "I arrived late and can no longer access the space",
        answer:
          "Your session ends at the booked time even if you start late, because another guest may be booked after you. If you're running behind, message your host. There's no refund for a missed session.\n\nIf you were on time and the code or instructions didn't work, contact us and we'll look into it.",
      },
    ],
  },
  {
    id: "bookings",
    title: "Booking & Cancellation Issues",
    items: [
      {
        question: "How do I cancel my booking?",
        answer:
          "Open Bookings in your dashboard, find the booking and choose Cancel booking. You'll see exactly what you'll get back before you confirm.\n\nFlexible gives a full refund up to 24 hours before the session, Moderate up to 48 hours and Strict up to 72 hours. Cancelling later than that gets 50% back on Flexible and Moderate, and nothing on Strict. The service fee isn't refunded when you cancel.",
      },
      {
        question: "I cancelled but haven't received my refund",
        answer:
          "We send refunds right away, but your bank can take 5 to 10 business days to show them. If it's been longer than that, contact us with the listing name and session date and we'll check with Stripe.",
      },
      {
        question: "I was charged but my booking didn't confirm",
        answer:
          "If the host approves bookings by request, you're seeing a hold, not a charge. It's released if they decline or don't answer in time.\n\nIf you booked an instant-book listing and it isn't confirmed after 15 minutes, contact us with the listing name, session time and the last 4 digits of your card.",
      },
      {
        question: "The host cancelled my booking. What happens?",
        answer:
          "You get a full refund, including the service fee. It's sent automatically and usually takes 5 to 10 business days to reach your card. We'll email you to confirm.",
      },
      {
        question: "Can I reschedule instead of cancelling?",
        answer:
          "Yes. Open the booking in your dashboard and choose Reschedule, then pick a new time. The length and price stay the same. Guests can reschedule up to 24 hours before the session.\n\nIf the host approves bookings by request, they also approve your new time. Refunds are still based on your original session time.",
      },
    ],
  },
  {
    id: "payouts",
    title: "Host Payout Issues",
    items: [
      {
        question: "I haven't received my payout",
        answer:
          "We release your payout about 24 hours after the session ends, in a once-a-day run, so it can take up to two days. Stripe then sends it to your bank. A new Stripe account's first payout can take a week or more.\n\nTo check on it, go to Account, then Payout settings, and choose View payout history. If a guest has an open support request about the booking, the payout is held until it's resolved.",
      },
      {
        question: "My Stripe account is showing as not connected",
        answer:
          "Go to Account, then Payout settings, and choose Continue setup. Stripe may need a few more details. If it says your payouts are still being verified, there's nothing more to do until Stripe finishes. If you're stuck, contact us from the email on your host account.",
      },
      {
        question: "How do I update my payout bank account?",
        answer:
          "Go to Account, then Payout settings, and choose Manage payout settings. This opens Stripe, where you can change your bank details. thrml never sees or stores them.",
      },
    ],
  },
  {
    id: "spaces",
    title: "Issues With a Space",
    items: [
      {
        question: "The space was not as described in the listing",
        answer:
          "Contact us within 24 hours of your session, with photos if you have them. Tell us what was different, such as a missing amenity or a space that wasn't clean. We review every report, and you may be due a full or partial refund.",
      },
      {
        question: "The equipment wasn't working when I arrived",
        answer:
          "Message your host right away, since they may be able to fix it. If you couldn't use the space, contact us within 24 hours of your session and tell us what happened. Photos help. The same goes if you couldn't get in because of a problem on the host's side.",
      },
      {
        question: "The space was not clean",
        answer:
          "Message your host so they know, then contact us with photos within 24 hours of your session.",
      },
      {
        question: "I'm a host and a guest caused damage or broke the rules",
        answer:
          "Open your listing in the dashboard, find the booking and choose Report a problem within 7 days of the session. Add photos if you can. We review every report. thrml doesn't provide property damage cover or take deposits, so contact your insurer too.",
      },
    ],
  },
  {
    id: "safety",
    title: "Safety Concerns",
    items: [
      {
        question: "I feel unsafe or experienced a threatening situation",
        answer:
          "If you're in immediate danger, call 911. Once you're safe, send us a request below under Safety Concern and tell us what happened. A person reviews every safety report, and we may suspend an account while we look into it.",
      },
      {
        question: "I want to report a host or guest for misconduct",
        answer:
          "Use the ⋯ menu on a listing, review or conversation and choose Report, or contact us below. We review reports within 24 hours, and we don't tell the person who reported them.",
      },
      {
        question: "I had a medical issue during a session",
        answer:
          "Look after your health first, and call 911 in an emergency. When you're able to, send us a request below under Safety Concern so a person can review what happened.",
      },
    ],
  },
  {
    id: "account",
    title: "Account Issues",
    items: [
      {
        question: "I can't log in to my account",
        answer:
          'Use the "Forgot password" link on the login page to reset your password by email. If you do not receive the reset email within a few minutes check your spam folder. If the issue persists email hello@usethrml.com from the email address associated with your account.',
      },
      {
        question: "I want to delete my account",
        answer:
          "Sign in, open your Profile and choose Close account at the bottom. You have 30 days to change your mind and reopen it. After that, your personal details are erased. We keep booking and payment records where the law requires it. You can also email hello@usethrml.com from the address on your account.",
      },
      {
        question: "I think my account has been compromised",
        answer:
          "Reset your password immediately using the Forgot Password link, then email hello@usethrml.com so we can review recent account activity and flag any suspicious bookings or transactions.",
      },
      {
        question: "How do I update my email address?",
        answer:
          "Go to Account and choose Change email. We'll send a confirmation link before your login email changes.",
      },
    ],
  },
]

export default function SupportPage() {
  const [openItems, setOpenItems] = useState<Record<string, string | null>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<SubmissionResult | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileFailed, setTurnstileFailed] = useState(false)
  const [bookings, setBookings] = useState<BookingOption[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [preparingFiles, setPreparingFiles] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const turnstileRef = useRef<TurnstileInstance | null>(null)
  const [form, setForm] = useState<FormState>({
    name: "",
    email: "",
    subject: "",
    bookingId: "",
    message: "",
  })
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const subjectRef = useRef<HTMLButtonElement>(null)
  const bookingIdInputRef = useRef<HTMLInputElement>(null)
  const bookingIdSelectRef = useRef<HTMLButtonElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const loadUser = async () => {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setIsAuthenticated(false)
        return
      }

      setIsAuthenticated(true)

      const fallbackEmail = user.email ?? ""
      const fallbackName =
        typeof user.user_metadata.full_name === "string" && user.user_metadata.full_name.trim()
          ? user.user_metadata.full_name.trim()
          : fallbackEmail.split("@")[0] || "thrml user"

      const [{ data: profile }, { data: bookingRows }] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
        supabase
          .from("bookings")
          .select("id, session_date, status, listing:listings(title)")
          .or(`guest_id.eq.${user.id},host_id.eq.${user.id}`)
          .order("session_date", { ascending: false })
          .limit(10),
      ])

      const resolvedName =
        typeof profile?.full_name === "string" && profile.full_name.trim() ? profile.full_name.trim() : fallbackName

      setForm((current) => ({
        ...current,
        name: resolvedName,
        email: fallbackEmail,
      }))

      const bookingOptions: BookingOption[] =
        bookingRows?.map((booking) => {
          const listing = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing
          const listingTitle =
            listing && typeof listing.title === "string" && listing.title.trim() ? listing.title.trim() : "Untitled listing"
          return {
            id: booking.id,
            sessionDate: booking.session_date,
            title: listingTitle,
            status: typeof booking.status === "string" ? booking.status : null,
          }
        }) ?? []

      setBookings(bookingOptions)
    }

    void loadUser()
  }, [])

  const orderedCategories = useMemo(() => GUIDE_CATEGORIES, [])

  const toggleQuestion = (categoryId: string, question: string) => {
    setOpenItems((current) => ({
      ...current,
      [categoryId]: current[categoryId] === question ? null : question,
    }))
  }

  const updateFormField = (field: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [field]: value }))
  }

  const validateForm = () => {
    const errors: FormErrors = {}
    const trimmedName = form.name.trim()
    const trimmedEmail = form.email.trim()
    const trimmedMessage = form.message.trim()

    if (trimmedName.length < 2) errors.name = "Name must be at least 2 characters."
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) errors.email = "Enter a valid email address."
    if (!SUPPORT_SUBJECTS.includes(form.subject as (typeof SUPPORT_SUBJECTS)[number])) {
      errors.subject = "Please select a topic."
    }
    if (trimmedMessage.length < 20) errors.message = "Message must be at least 20 characters."
    if (trimmedMessage.length > 500) errors.message = "Message cannot exceed 500 characters."

    const rawBookingId = form.bookingId.trim()
    if (!isAuthenticated && rawBookingId.length > 0) {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      if (!uuidPattern.test(rawBookingId)) {
        errors.bookingId = "Booking reference must be a valid UUID."
      }
    }

    return errors
  }

  const focusFirstInvalidField = (errors: FormErrors) => {
    const order: Array<keyof FormState> = ["name", "email", "subject", "bookingId", "message"]
    const firstInvalid = order.find((field) => Boolean(errors[field]))
    if (!firstInvalid) return

    if (firstInvalid === "name") {
      nameRef.current?.focus()
      return
    }
    if (firstInvalid === "email") {
      emailRef.current?.focus()
      return
    }
    if (firstInvalid === "subject") {
      subjectRef.current?.focus()
      return
    }
    if (firstInvalid === "bookingId") {
      if (isAuthenticated) {
        bookingIdSelectRef.current?.focus()
      } else {
        bookingIdInputRef.current?.focus()
      }
      return
    }
    messageRef.current?.focus()
  }

  const mapServerErrors = (errors: Record<string, string> | null | undefined): FormErrors => {
    if (!errors) return {}
    return {
      name: errors.name,
      email: errors.email,
      subject: errors.subject,
      message: errors.message,
      bookingId: errors.booking_id,
    }
  }

  const formatBookingDate = (value: string | null) => {
    if (!value) return "Date TBD"
    const date = new Date(`${value}T12:00:00`)
    if (Number.isNaN(date.getTime())) return "Date TBD"
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date)
  }

  const resetAfterSuccess = () => {
    setSubmitted(null)
    setSubmitError(null)
    setFieldErrors({})
    setTurnstileToken(null)
    turnstileRef.current?.reset()
    setFiles([])
    setFileError(null)
    setForm((current) => ({
      ...current,
      subject: "",
      bookingId: "",
      message: "",
    }))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return
    setSubmitError(null)
    const formData = new FormData(event.currentTarget)
    const website = typeof formData.get("website") === "string" ? (formData.get("website") as string).trim() : ""

    const nextErrors = validateForm()
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      focusFirstInvalidField(nextErrors)
      return
    }

    setIsSubmitting(true)

    try {
      const body = new FormData()
      body.set("name", form.name.trim())
      body.set("email", form.email.trim())
      body.set("subject", form.subject)
      body.set("booking_id", form.bookingId.trim())
      body.set("message", form.message.trim())
      body.set("website", website)
      body.set("turnstile_token", turnstileToken ?? "")
      files.forEach((file) => body.append("attachments", file))
      const response = await fetch("/api/support", { method: "POST", body })

      const payload = (await response.json().catch(() => null)) as
        | {
            error?: string
            errors?: Record<string, string>
            ticket_number?: string
            priority?: SupportPriority
          }
        | null

      if (!response.ok) {
        if (response.status === 400 && payload?.errors) {
          const mappedErrors = mapServerErrors(payload.errors)
          setFieldErrors(mappedErrors)
          if (payload.errors.attachments) {
            setFileError(payload.errors.attachments)
            return
          }
          if (payload.errors.turnstile) {
            setTurnstileToken(null)
            turnstileRef.current?.reset()
            setSubmitError(payload.errors.turnstile)
            return
          }
          focusFirstInvalidField(mappedErrors)
          return
        }
        setSubmitError(`Something went wrong. Please try again or email us at ${SUPPORT_CONTACT_EMAIL}`)
        setTurnstileToken(null)
        turnstileRef.current?.reset()
        return
      }

      const priority = payload?.priority === "urgent" || payload?.priority === "high" ? payload.priority : "normal"
      setSubmitted({
        ticketNumber: payload?.ticket_number ?? "TRM-XXXX",
        email: form.email.trim(),
        responseTime: supportResponseTime(priority),
      })
      setFieldErrors({})
    } catch (submitError) {
      console.error("Support form submit failed", submitError)
      setSubmitError(`Something went wrong. Please try again or email us at ${SUPPORT_CONTACT_EMAIL}`)
      setTurnstileToken(null)
      turnstileRef.current?.reset()
    } finally {
      setIsSubmitting(false)
    }
  }

  const MAX_FILES = 4
  const MAX_TOTAL_BYTES = 4 * 1024 * 1024
  const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"]

  const addFiles = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    setFileError(null)
    setPreparingFiles(true)
    try {
      const incoming = Array.from(picked)
      const unsupported = incoming.find((f) => !ACCEPTED.includes(f.type))
      if (unsupported) {
        setFileError("Attach photos (JPG, PNG, WebP, HEIC) or PDFs.")
        return
      }
      const shrunk = await Promise.all(incoming.map((f) => compressImageForUpload(f)))
      const next = [...files, ...shrunk].slice(0, MAX_FILES)
      const total = next.reduce((sum, f) => sum + f.size, 0)
      if (total > MAX_TOTAL_BYTES) {
        setFileError("Attachments must add up to less than 4 MB. Try fewer files or a smaller PDF.")
        return
      }
      if (files.length + shrunk.length > MAX_FILES) setFileError(`You can attach up to ${MAX_FILES} files.`)
      setFiles(next)
    } finally {
      setPreparingFiles(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const formatSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

  return (
    <main className="mx-auto max-w-6xl scroll-smooth px-4 py-12 text-[#1A1410] md:px-8 md:py-16">
      <header className="max-w-3xl">
        <h1 className="font-serif text-4xl md:text-5xl">How can we help?</h1>
        <p className="mt-4 text-base text-[#5F5148]">
          Find answers below or send us a message and we&apos;ll get back to you as soon as we can.
        </p>
        <p className="mt-4 text-sm text-[#6B5B50]">
          <Link href="/faq" className="text-[#C75B3A] transition-colors hover:text-[#B45033]">
            Looking for FAQs? Visit our FAQ page &rarr;
          </Link>
        </p>
      </header>

      <section className="mt-10" aria-labelledby="quick-help-heading">
        <h2 id="quick-help-heading" className="font-serif text-2xl text-[#1A1410] md:text-3xl">
          Quick help
        </h2>
        <p className="mt-2 text-sm text-[#5F5148]">Start with the most common issues below.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {HELP_TILES.map((tile) => {
            const Icon = tile.icon
            return (
              <a
                key={tile.href}
                href={tile.href}
                className="group rounded-2xl border border-warm-100 bg-white p-5 text-center shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#E4C9B4] hover:shadow-md"
              >
                <Icon className="mx-auto size-6 text-[#7A675B] transition-colors group-hover:text-[#C75B3A]" />
                <p className="mt-3 text-sm font-medium text-[#2F241E]">{tile.label}</p>
              </a>
            )
          })}
        </div>
      </section>

      <section className="mt-12" aria-labelledby="guides-heading">
        <h2 id="guides-heading" className="font-serif text-2xl text-[#1A1410] md:text-3xl">
          Troubleshooting guides
        </h2>
        <p className="mt-2 text-sm text-[#5F5148]">
          We&apos;re a small team, so we designed this page to help you solve most issues quickly on your own.
        </p>

        <div className="mt-6 space-y-10">
          {orderedCategories.map((category) => (
            <section
              key={category.id}
              id={category.id}
              className="scroll-mt-24 rounded-2xl border border-warm-100 bg-white p-5 shadow-sm md:p-6"
              aria-labelledby={`${category.id}-heading`}
            >
              <h3 id={`${category.id}-heading`} className="font-serif text-2xl text-[#1A1410]">
                {category.title}
              </h3>
              <div className="mt-4 space-y-3">
                {category.items.map((item) => {
                  const isOpen = openItems[category.id] === item.question
                  const answerId = `${category.id}-${item.question}`.toLowerCase().replace(/[^a-z0-9]+/g, "-")

                  return (
                    <article key={item.question} className="overflow-hidden rounded-xl border border-warm-100 bg-[#FFFEFD]">
                      <button
                        type="button"
                        onClick={() => toggleQuestion(category.id, item.question)}
                        aria-expanded={isOpen}
                        aria-controls={answerId}
                        className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left text-[15px] font-medium text-[#1A1410] transition-colors hover:bg-[#FCFAF7]"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={cn(
                            "size-5 shrink-0 text-[#6D5D52] transition-transform duration-300",
                            isOpen && "rotate-180"
                          )}
                        />
                      </button>
                      <div
                        className={cn(
                          "grid transition-all duration-300 ease-out",
                          isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                        )}
                      >
                        <div className="overflow-hidden">
                          <p
                            id={answerId}
                            className="whitespace-pre-line px-4 pb-4 text-sm leading-relaxed text-[#2F241E] md:text-[15px]"
                          >
                            {item.answer}
                          </p>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      </section>

      <section
        className="mt-14 rounded-2xl border border-warm-100 bg-white p-6 shadow-sm md:p-8"
        aria-labelledby="contact-heading"
      >
        <h2 id="contact-heading" className="font-serif text-2xl text-[#1A1410] md:text-3xl">
          Still need help?
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[#5F5148]">
          Send us a message and we&apos;ll get back to you as soon as we can. We&apos;re a small team so we appreciate your
          patience.
        </p>

        {submitted ? (
          <div className="mt-6 rounded-xl border border-[#D7E8DC] bg-[#F7FCF8] p-6 text-[#2F241E]">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-6 text-[#2E8E57]" />
              <div>
                <h3 className="font-serif text-2xl text-[#1A1410]">Message sent</h3>
                <p className="mt-1 text-sm text-[#4D4138]">Check your inbox for a confirmation.</p>
              </div>
            </div>
            <p className="mt-5 text-center text-3xl font-bold tracking-wide text-[#C75B3A]">{submitted.ticketNumber}</p>
            <p className="mt-3 text-sm text-[#4D4138]">
              We&apos;ll get back to you at {submitted.email} {submitted.responseTime}.
            </p>
            {isAuthenticated ? (
              <p className="mt-2 text-sm text-[#4D4138]">
                You can follow it and reply from{" "}
                <Link href="/dashboard/support" className="font-medium text-[#C75B3A] hover:text-[#B45033]">
                  Help requests
                </Link>{" "}
                in your dashboard.
              </p>
            ) : null}
            <button
              type="button"
              onClick={resetAfterSuccess}
              className="mt-5 text-sm font-medium text-[#C75B3A] transition-colors hover:text-[#B45033]"
            >
              Submit another request →
            </button>
          </div>
        ) : (
          <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
            {/* Honeypot - hidden from real users, bots will fill this */}
            <input
              type="text"
              name="website"
              autoComplete="off"
              tabIndex={-1}
              aria-hidden="true"
              style={{ display: "none" }}
            />
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="support-name">
                  {isAuthenticated && form.name ? `Logged in as ${form.name}` : "Name"}
                </Label>
                <Input
                  ref={nameRef}
                  id="support-name"
                  required
                  value={form.name}
                  onChange={(event) => updateFormField("name", event.target.value)}
                  readOnly={isAuthenticated}
                  disabled={isSubmitting}
                  className="h-11 border-warm-100 bg-[#FCFAF7]"
                />
                {fieldErrors.name ? <p className="text-xs text-[#B93838]">{fieldErrors.name}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="support-email">Email</Label>
                <Input
                  ref={emailRef}
                  id="support-email"
                  type="email"
                  required
                  value={form.email}
                  onChange={(event) => updateFormField("email", event.target.value)}
                  readOnly={isAuthenticated}
                  disabled={isSubmitting}
                  className="h-11 border-warm-100 bg-[#FCFAF7]"
                />
                {fieldErrors.email ? <p className="text-xs text-[#B93838]">{fieldErrors.email}</p> : null}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="support-subject">Topic</Label>
              <Select
                value={form.subject}
                onValueChange={(value) => updateFormField("subject", value)}
                disabled={isSubmitting}
              >
                <SelectTrigger
                  ref={subjectRef}
                  id="support-subject"
                  className={cn(
                    "h-11 w-full border-warm-100 bg-[#FCFAF7] text-[#1A1410] data-[placeholder]:text-[#7C6A5F]",
                    fieldErrors.subject ? "border-[#B93838]" : ""
                  )}
                >
                  <SelectValue placeholder="Select a topic" />
                </SelectTrigger>
                <SelectContent className="z-[400] border-warm-100 bg-[#FFFEFD] text-[#1A1410]">
                  {SUPPORT_TOPIC_OPTIONS.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="cursor-pointer text-[#2F241E] focus:bg-[#F7ECE3] focus:text-[#1A1410]"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.subject ? <p className="text-xs text-[#B93838]">{fieldErrors.subject}</p> : null}
            </div>

            {isAuthenticated ? (
              <div className="space-y-2">
                <Label htmlFor="support-booking-id-select">Booking Reference (optional)</Label>
                <Select
                  value={form.bookingId || NO_BOOKING_VALUE}
                  onValueChange={(value) => updateFormField("bookingId", value === NO_BOOKING_VALUE ? "" : value)}
                  disabled={isSubmitting}
                >
                  <SelectTrigger
                    ref={bookingIdSelectRef}
                    id="support-booking-id-select"
                    className={cn(
                      "h-11 w-full border-warm-100 bg-[#FCFAF7] text-[#1A1410] data-[placeholder]:text-[#7C6A5F]",
                      fieldErrors.bookingId ? "border-[#B93838]" : ""
                    )}
                  >
                    <SelectValue placeholder="Not related to a booking" />
                  </SelectTrigger>
                  <SelectContent className="z-[400] border-warm-100 bg-[#FFFEFD] text-[#1A1410]">
                    <SelectItem
                      value={NO_BOOKING_VALUE}
                      className="cursor-pointer text-[#2F241E] focus:bg-[#F7ECE3] focus:text-[#1A1410]"
                    >
                      Not related to a booking
                    </SelectItem>
                    {bookings
                      .filter(
                        (booking) =>
                          form.subject !== "Safety Concern" || !NOT_A_SESSION_STATUSES.has(booking.status ?? "")
                      )
                      .map((booking) => {
                        const statusLabel = booking.status ? BOOKING_STATUS_LABEL[booking.status] : null
                        return (
                          <SelectItem
                            key={booking.id}
                            value={booking.id}
                            className="cursor-pointer text-[#2F241E] focus:bg-[#F7ECE3] focus:text-[#1A1410]"
                          >
                            {`${booking.title} · ${formatBookingDate(booking.sessionDate)}${statusLabel ? ` · ${statusLabel}` : ""}`}
                          </SelectItem>
                        )
                      })}
                  </SelectContent>
                </Select>
                {fieldErrors.bookingId ? <p className="text-xs text-[#B93838]">{fieldErrors.bookingId}</p> : null}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="support-booking-id">Booking Reference (optional)</Label>
                <Input
                  ref={bookingIdInputRef}
                  id="support-booking-id"
                  value={form.bookingId}
                  onChange={(event) => updateFormField("bookingId", event.target.value)}
                  placeholder="Booking ID from your confirmation email"
                  disabled={isSubmitting}
                  className="h-11 border-warm-100 bg-[#FCFAF7]"
                />
                <p className="text-xs text-[#6B5B50]">
                  Optional - include if your issue relates to a specific booking.
                </p>
                {fieldErrors.bookingId ? <p className="text-xs text-[#B93838]">{fieldErrors.bookingId}</p> : null}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="support-message">Message</Label>
              <Textarea
                ref={messageRef}
                id="support-message"
                required
                rows={5}
                minLength={20}
                maxLength={500}
                value={form.message}
                onChange={(event) => updateFormField("message", event.target.value)}
                placeholder="Please describe your issue in as much detail as possible..."
                disabled={isSubmitting}
                className="min-h-36 border-warm-100 bg-[#FCFAF7]"
              />
              <p
                className={cn(
                  "text-right text-xs",
                  form.message.length >= 500
                    ? "text-[#B93838]"
                    : form.message.length >= 450
                      ? "text-[#B37413]"
                      : "text-[#6B5B50]"
                )}
              >
                {form.message.length} / 500
              </p>
              {fieldErrors.message ? <p className="text-xs text-[#B93838]">{fieldErrors.message}</p> : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="support-attachments">
                Photos or documents (optional)
              </Label>
              <p className="text-xs text-[#6B5B50]">
                {form.subject === "Safety Concern" || form.subject === "Listing Issue"
                  ? "Photos help us act faster. "
                  : ""}
                Up to {MAX_FILES} photos or PDFs. Only our team can see them.
              </p>
              <input
                ref={fileInputRef}
                id="support-attachments"
                type="file"
                multiple
                accept={ACCEPTED.join(",")}
                className="sr-only"
                disabled={isSubmitting || preparingFiles || files.length >= MAX_FILES}
                onChange={(event) => void addFiles(event.target.files)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSubmitting || preparingFiles || files.length >= MAX_FILES}
                className="inline-flex items-center gap-2 rounded-full border border-warm-100 bg-[#FCFAF7] px-4 py-2 text-sm text-[#2F241E] transition-colors hover:border-[#E4C9B4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {preparingFiles ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
                {preparingFiles ? "Preparing…" : "Add files"}
              </button>
              {files.length > 0 ? (
                <ul className="space-y-1">
                  {files.map((file, index) => (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#FCFAF7] px-3 py-1.5 text-sm text-[#2F241E]"
                    >
                      <span className="truncate">
                        {file.name} <span className="text-xs text-[#6B5B50]">· {formatSize(file.size)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                        disabled={isSubmitting}
                        className="shrink-0 text-xs text-[#C75B3A] hover:text-[#B45033]"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {fileError ? <p className="text-xs text-[#B93838]">{fileError}</p> : null}
            </div>

            {TURNSTILE_SITE_KEY ? (
              <Turnstile
                ref={turnstileRef}
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={(token) => {
                  setTurnstileToken(token)
                  setTurnstileFailed(false)
                }}
                onExpire={() => setTurnstileToken(null)}
                onError={() => {
                  setTurnstileToken(null)
                  setTurnstileFailed(true)
                }}
              />
            ) : null}

            <div className="space-y-2">
              {submitError ? (
                <p className="rounded-md border border-[#F0C7C7] bg-[#FFF5F5] px-3 py-2 text-sm text-[#B93838]">
                  {submitError}
                </p>
              ) : null}
              <Button
                type="submit"
                disabled={isSubmitting || form.message.length >= 500 || !turnstileToken}
                className="w-full rounded-full bg-[#C75B3A] px-6 text-white hover:bg-[#B45033] sm:w-auto"
              >
                {isSubmitting ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Sending...
                  </span>
                ) : (
                  "Send message"
                )}
              </Button>
              {TURNSTILE_SITE_KEY && !turnstileToken && !isSubmitting ? (
                <p className="text-xs text-[#6B5B50]">
                  {turnstileFailed
                    ? `The security check didn't load. Refresh the page, or email us at ${SUPPORT_CONTACT_EMAIL}.`
                    : "Running a quick security check. The button turns on when it's done."}
                </p>
              ) : null}
            </div>
          </form>
        )}
      </section>

      <p className="mt-8 text-sm text-[#6B5B50]">
        <Link href="/faq" className="text-[#C75B3A] transition-colors hover:text-[#B45033]">
          Looking for FAQs? Visit our FAQ page &rarr;
        </Link>
      </p>
    </main>
  )
}
