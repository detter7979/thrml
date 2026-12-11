import { renderThrmlEmail, buildPlainText, type ThrmlEmailLayoutProps } from "@/lib/emails/render-layout"
import { supportResponseTime, type SupportPriority, type SupportSubject } from "@/lib/support"

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "")

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function formatMessageHtml(message: string) {
  return escapeHtml(message).replaceAll("\n", "<br/>")
}

function formatBookingReference(bookingId: string | null) {
  if (!bookingId) return null
  return `#${bookingId.slice(0, 8)}`
}

function formatSubmittedAt(dateIso: string | null | undefined) {
  const date = dateIso ? new Date(dateIso) : new Date()
  if (Number.isNaN(date.getTime())) return "Unknown time"

  const datePart = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Los_Angeles",
  }).format(date)

  const timePart = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
    timeZoneName: "short",
  }).format(date)

  return `${datePart} at ${timePart}`
}

export async function buildSupportConfirmationEmail(data: {
  name: string
  ticketNumber: string
  subject: SupportSubject
  bookingId: string | null
  message: string
  priority: SupportPriority
}) {
  const safeName = escapeHtml(data.name)
  const safeSubject = escapeHtml(data.subject)
  const safeTicket = escapeHtml(data.ticketNumber)
  const safeMessage = formatMessageHtml(data.message)
  const bookingRef = formatBookingReference(data.bookingId)
  const responseWindow = supportResponseTime(data.priority)
  const supportUrl = `${APP_URL}/support`

  const contentHtml = `
    <div class="t-panel" style="margin:4px 0 22px;padding:18px 20px;background:#FFFFFF;border:1px solid #DDD4C8;border-radius:16px;">
      <div class="t-muted" style="font-size:11px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#7A6355;">Ticket</div>
      <div class="t-ink" style="margin:4px 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#1A1410;">${safeTicket}</div>
      <div class="t-muted" style="font-size:11px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#7A6355;">Topic</div>
      <div class="t-ink" style="margin:4px 0 0;font-size:15px;line-height:1.5;color:#1A1410;">${safeSubject}${bookingRef ? ` &middot; booking ${escapeHtml(bookingRef)}` : ""}</div>
      <div class="t-text" style="margin:14px 0 0;padding:12px 0 0;border-top:1px solid #EDE8E2;font-size:14px;line-height:1.6;color:#5A4A3F;">${safeMessage}</div>
    </div>`

  const layout: ThrmlEmailLayoutProps = {
    preview: `Your ticket number is ${data.ticketNumber}`,
    kicker: "Support",
    title: "We received your message.",
    greeting: `Hi ${data.name},`,
    paragraphs: [
      `Thanks for reaching out. We usually reply ${responseWindow}.`,
      ...(data.subject === "Safety Concern"
        ? [
            "A person on our team reviews every safety report before anything else happens, including refunds. If anyone needs medical help, please call 911 first.",
          ]
        : []),
      "Want to add anything? Reply to this email, or follow your request from Help requests in your dashboard.",
    ],
    contentHtml,
    cta: { label: "Visit support", href: supportUrl },
  }

  const html = await renderThrmlEmail(layout)

  const text = [
    `Hi ${data.name},`,
    "",
    "We received your message and will get back to you as soon as possible.",
    `Ticket number: ${data.ticketNumber}`,
    `Topic: ${data.subject}`,
    bookingRef ? `Booking reference: ${bookingRef}` : null,
    "",
    "Your message:",
    data.message,
    "",
    `Expected response time: ${responseWindow}.`,
    data.subject === "Safety Concern"
      ? "A person on our team reviews every safety report before anything else happens, including refunds. If anyone needs medical help, please call 911 first."
      : null,
    "Reply to this email to add more detail, or follow your request from Help requests in your dashboard.",
    `Visit Support Center: ${supportUrl}`,
    "thrml · usethrml.com",
  ]
    .filter(Boolean)
    .join("\n")

  return {
    subject: `We got your message: ${data.ticketNumber}`,
    html,
    text,
  }
}

function priorityFlag(priority: SupportPriority) {
  if (priority === "urgent") return "🔴 URGENT "
  if (priority === "high") return "🟠 HIGH "
  return ""
}

export async function buildSupportInternalAlertEmail(data: {
  ticketNumber: string
  priority: SupportPriority
  subject: SupportSubject
  submittedAt: string | null
  name: string
  email: string
  userId: string | null
  bookingId: string | null
  message: string
  attachments?: Array<{ name: string; url: string | null }>
}) {
  const attachmentLinks = (data.attachments ?? []).filter((a) => a.url)
  const submittedLabel = formatSubmittedAt(data.submittedAt)
  const safeTicket = escapeHtml(data.ticketNumber)
  const safePriority = escapeHtml(data.priority.toUpperCase())
  const safeSubject = escapeHtml(data.subject)
  const safeName = escapeHtml(data.name)
  const safeEmail = escapeHtml(data.email)
  const safeUserId = escapeHtml(data.userId ?? "Guest (unauthenticated)")
  const safeBooking = escapeHtml(data.bookingId ?? "Not provided")
  const safeMessage = formatMessageHtml(data.message)

  const contentHtml = `
      <h2 style="margin:0 0 12px;">New support ticket</h2>
      <p style="margin:0 0 4px;"><strong>Ticket:</strong> ${safeTicket}</p>
      <p style="margin:0 0 4px;"><strong>Priority:</strong> <strong>${safePriority}</strong></p>
      <p style="margin:0 0 4px;"><strong>Topic:</strong> ${safeSubject}</p>
      <p style="margin:0 0 4px;"><strong>Submitted:</strong> ${escapeHtml(submittedLabel)}</p>
      <p style="margin:0 0 4px;"><strong>Name:</strong> ${safeName}</p>
      <p style="margin:0 0 4px;"><strong>Email:</strong> <a href="mailto:${safeEmail}">${safeEmail}</a></p>
      <p style="margin:0 0 4px;"><strong>User ID:</strong> ${safeUserId}</p>
      <p style="margin:0 0 14px;"><strong>Booking ID:</strong> ${safeBooking}</p>
      <blockquote style="margin:0;padding:12px 14px;background:#F6F2ED;border-left:4px solid #C75B3A;">
        ${safeMessage}
      </blockquote>
      ${
        attachmentLinks.length
          ? `<p style="margin:14px 0 4px;"><strong>Attachments</strong> (links work for 7 days; also in the disputes dashboard):</p>
      <ul style="margin:0;padding-left:18px;">${attachmentLinks
        .map((a) => `<li><a href="${escapeHtml(a.url ?? "")}">${escapeHtml(a.name)}</a></li>`)
        .join("")}</ul>`
          : ""
      }
  `

  const html = await renderThrmlEmail({
    preview: `New support ticket: ${data.ticketNumber}`,
    kicker: "Internal",
    title: "New support ticket",
    contentHtml,
  })

  const text = [
    "New support ticket",
    `Ticket: ${data.ticketNumber}`,
    `Priority: ${data.priority}`,
    `Topic: ${data.subject}`,
    `Submitted: ${submittedLabel}`,
    `Name: ${data.name}`,
    `Email: ${data.email}`,
    `User ID: ${data.userId ?? "Guest (unauthenticated)"}`,
    `Booking ID: ${data.bookingId ?? "Not provided"}`,
    "",
    "Message:",
    data.message,
    ...(attachmentLinks.length
      ? ["", "Attachments (links work for 7 days):", ...attachmentLinks.map((a) => `${a.name}: ${a.url}`)]
      : []),
  ].join("\n")

  return {
    subject: `${priorityFlag(data.priority)}${data.ticketNumber}: ${data.subject}`,
    html,
    text,
  }
}

export async function buildHumanReviewEscalationEmail(data: {
  ticketNumber: string
  subject: string
  name: string
  email: string
  bookingId: string | null
  disputeCategory: string
  confidence: string
  recommendedAction: string
  refundAmount: number
  refundPct: number
  humanReviewReason: string | null
  classificationReasoning: string
  executionAction?: string | null
  executionError?: string | null
}) {
  const reviewUrl = `${APP_URL}/admin/inbox/disputes`
  const safeTicket = escapeHtml(data.ticketNumber)
  const safeSubject = escapeHtml(data.subject)
  const safeName = escapeHtml(data.name)
  const safeEmail = escapeHtml(data.email)
  const safeCategory = escapeHtml(data.disputeCategory)
  const safeConfidence = escapeHtml(data.confidence)
  const safeAction = escapeHtml(data.recommendedAction)
  const safeReason = escapeHtml(data.humanReviewReason ?? "Agent flagged for human review")
  const safeReasoning = formatMessageHtml(data.classificationReasoning)
  const bookingRef = formatBookingReference(data.bookingId)
  const safeExecution = data.executionAction ? escapeHtml(data.executionAction) : null
  const safeExecError = data.executionError ? escapeHtml(data.executionError) : null
  const refundLine =
    data.refundAmount > 0
      ? `$${data.refundAmount.toFixed(2)} (${data.refundPct}% suggested)`
      : "None suggested"

  const contentHtml = `
      <p style="margin:0 0 4px;"><strong>Ticket:</strong> ${safeTicket}</p>
      <p style="margin:0 0 4px;"><strong>Topic:</strong> ${safeSubject}</p>
      <p style="margin:0 0 4px;"><strong>Guest:</strong> ${safeName} (<a href="mailto:${safeEmail}">${safeEmail}</a>)</p>
      ${bookingRef ? `<p style="margin:0 0 4px;"><strong>Booking:</strong> ${escapeHtml(bookingRef)}</p>` : ""}
      <p style="margin:0 0 4px;"><strong>Category:</strong> ${safeCategory}</p>
      <p style="margin:0 0 4px;"><strong>Confidence:</strong> ${safeConfidence}</p>
      <p style="margin:0 0 4px;"><strong>Recommended action:</strong> ${safeAction}</p>
      <p style="margin:0 0 4px;"><strong>Suggested refund:</strong> ${escapeHtml(refundLine)}</p>
      <p style="margin:0 0 4px;"><strong>Escalation reason:</strong> ${safeReason}</p>
      ${safeExecution ? `<p style="margin:0 0 4px;"><strong>Execution:</strong> ${safeExecution}</p>` : ""}
      ${safeExecError ? `<p style="margin:0 0 14px;color:#C0392B;"><strong>Execution error:</strong> ${safeExecError}</p>` : ""}
      <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:0.05em;color:#796A5E;">Agent reasoning</p>
      <blockquote style="margin:0;padding:12px 14px;background:#F6F2ED;border-left:4px solid #C75B3A;">
        ${safeReasoning}
      </blockquote>
  `

  const html = await renderThrmlEmail({
    preview: `Human review: ${data.ticketNumber}`,
    kicker: "Disputes",
    title: "Human review required",
    paragraphs: [
      "The dispute agent classified this ticket but did not auto-resolve it. Review and approve in the admin inbox.",
    ],
    contentHtml,
    cta: { label: "Open disputes inbox", href: reviewUrl },
  })

  const text = [
    "Human review required: dispute agent escalation",
    `Review: ${reviewUrl}`,
    "",
    `Ticket: ${data.ticketNumber}`,
    `Topic: ${data.subject}`,
    `Guest: ${data.name} (${data.email})`,
    bookingRef ? `Booking: ${bookingRef}` : null,
    `Category: ${data.disputeCategory}`,
    `Confidence: ${data.confidence}`,
    `Recommended action: ${data.recommendedAction}`,
    `Suggested refund: ${refundLine}`,
    `Escalation reason: ${data.humanReviewReason ?? "Agent flagged for human review"}`,
    data.executionAction ? `Execution: ${data.executionAction}` : null,
    data.executionError ? `Execution error: ${data.executionError}` : null,
    "",
    "Agent reasoning:",
    data.classificationReasoning,
  ]
    .filter(Boolean)
    .join("\n")

  const urgent =
    data.subject.toLowerCase().includes("safety") ||
    (data.humanReviewReason ?? "").toLowerCase().includes("safety")

  return {
    subject: `${urgent ? "🔴 URGENT " : ""}[Human review] ${data.ticketNumber}: ${data.subject}`,
    html,
    text,
  }
}
