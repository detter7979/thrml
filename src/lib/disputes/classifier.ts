import Anthropic from "@anthropic-ai/sdk"

import { CLAUDE_MODEL } from "@/lib/agent/model"
import { resolveSkillText } from "@/lib/agent/skill-route"

export type DisputeCategory =
  | "access_failure"
  | "space_not_as_described"
  | "guest_no_show"
  | "host_no_show"
  | "early_termination"
  | "billing_error"
  | "general_help"
  | "safety_injury"
  | "unclear"

export type RecommendedAction =
  | "full_refund"
  | "partial_refund"
  | "no_refund"
  | "host_penalty"
  | "flag_for_human"
  | "send_info"
  | "no_action"

export type ClassificationResult = {
  dispute_category: DisputeCategory
  confidence: "high" | "medium" | "low"
  classification_reasoning: string
  recommended_action: RecommendedAction
  refund_pct: number
  refund_amount: number
  host_penalty_pct: number
  requires_human_review: boolean
  human_review_reason: string | null
  suggested_reply: string
  raw_response: string
}

export type BookingContext = {
  booking_id: string | null
  guest_id: string | null
  booking_status: string | null
  total_charged: number
  session_date: string | null
  start_time: string | null
  hours_until_session: number | null
  cancellation_policy: string | null
  guest_dispute_count: number
  host_dispute_count: number
  host_cancellation_count: number
  has_safety_mention: boolean
  /** Earlier tickets from this guest that were classified as safety/injury (last 365 days). */
  guest_prior_safety_claims?: number
}

/** Safety refunds wait this long so a person can check the report first. */
export const SAFETY_REFUND_HOLD_HOURS = 24

export function applySafetyOverride(
  booking: BookingContext,
  parsed: Omit<ClassificationResult, "refund_amount" | "raw_response">,
  guestName: string
): Omit<ClassificationResult, "refund_amount" | "raw_response"> {
  if (!booking.has_safety_mention) return parsed

  const firstName = guestName.trim().split(/\s+/)[0] || "there"
  const priorClaims = booking.guest_prior_safety_claims ?? 0

  // A guest's first safety report is refunded straight away: someone who may be hurt shouldn't
  // wait on a review. Later safety reports from the same guest go to a person first, so the
  // automatic refund can't be used as a free cancellation. They're still treated as urgent.
  if (priorClaims >= 1) {
    return {
      ...parsed,
      dispute_category: "safety_injury",
      confidence: "high",
      classification_reasoning: `Safety-related language detected. This guest has ${priorClaims} earlier safety report(s) in the last year, so the automatic refund doesn't apply; a person reviews it first.`,
      recommended_action: "flag_for_human",
      refund_pct: 0,
      host_penalty_pct: 0,
      requires_human_review: true,
      human_review_reason: `Repeat safety report (${priorClaims} earlier in the last year). Check on the guest first, then decide on a refund.`,
      suggested_reply: `Hi ${firstName}, thank you for telling us, and we're sorry this happened. A member of our team is reviewing your report now and will contact you directly, usually within a few hours. If anyone needs medical help, please call 911 first.`,
    }
  }

  // A guest's first safety report gets a full refund, but not instantly: it waits
  // SAFETY_REFUND_HOLD_HOURS so a person can catch a mistaken or misfiled report.
  // If nobody acts, the disputes cron issues the refund once the hold ends.
  return {
    ...parsed,
    dispute_category: "safety_injury",
    confidence: "high",
    classification_reasoning: `Safety-related language detected. Safety Override applied: full refund, held ${SAFETY_REFUND_HOLD_HOURS} hours for review before it is issued.`,
    recommended_action: "full_refund",
    refund_pct: 100,
    host_penalty_pct: parsed.host_penalty_pct ?? 0,
    requires_human_review: true,
    human_review_reason: `Safety hold: the full refund goes out automatically after ${SAFETY_REFUND_HOLD_HOURS} hours unless you approve it sooner or reject it. Check on the guest first.`,
    suggested_reply: `Hi ${firstName}, thank you for telling us, and we're sorry this happened. A member of our team is reviewing your report and will be in touch soon. If your booking qualifies for a refund, we'll process it within about a day and email you when it's done. If anyone needs medical help, please call 911 first.`,
  }
}

/**
 * Pulls the JSON object out of a model reply, tolerating code fences or a stray
 * sentence before or after it.
 */
export function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json|```/g, "").trim()
  const start = cleaned.indexOf("{")
  const end = cleaned.lastIndexOf("}")
  if (start === -1 || end <= start) return cleaned
  return cleaned.slice(start, end + 1)
}

// Room for the JSON plus any thinking the model does first. 1000 was too tight:
// replies were cut off mid-JSON and every one of those tickets was flagged.
const MAX_TOKENS = 4000

export async function classifyDispute(
  ticket: {
    subject: string
    message: string
    name: string
    email: string
    ticket_number: string
  },
  booking: BookingContext,
  policyText: string
): Promise<ClassificationResult> {
  const client = new Anthropic()

  const systemPrompt = `You are a dispute resolution agent for thrml, a peer-to-peer wellness space marketplace.
You evaluate guest and host disputes and recommend resolutions strictly based on the provided policy.
You ALWAYS respond with valid JSON only: no preamble, no markdown, no explanation outside the JSON object.

POLICY DOCUMENT:
${policyText}

ESCALATION RULES (override any other recommendation):
- If has_safety_mention is true and guest_prior_safety_claims is 0 → Safety Override: dispute_category MUST be safety_injury, recommended_action MUST be full_refund, refund_pct MUST be 100, confidence MUST be high. The refund is held 24 hours for a person to review before it is issued, so do not tell the guest it has already been processed.
- If has_safety_mention is true and guest_prior_safety_claims >= 1 → dispute_category MUST be safety_injury, recommended_action MUST be flag_for_human, requires_human_review MUST be true.
- If total_charged > 200 → requires_human_review must be true, confidence must be 'medium' or 'low' (unless Safety Override applies)
- If guest_dispute_count >= 2 → requires_human_review must be true, note in reasoning
- If host_dispute_count >= 3 → add host_penalty, requires_human_review must be true
- If message contains any variation of "lawyer", "legal", "sue", "court" → requires_human_review must be true
- If booking_status is declined, expired or pending_host, the guest was never charged (total_charged is 0): recommend no_refund or send_info, never a refund.

Keep classification_reasoning to 2-3 sentences and suggested_reply under 120 words.`

  const userPrompt = `Evaluate this support ticket and booking context. Return JSON only.

TICKET:
Subject: ${ticket.subject}
Message: ${ticket.message}
Guest name: ${ticket.name}

BOOKING CONTEXT:
${JSON.stringify(booking, null, 2)}

Return this exact JSON shape (no other text):
{
  "dispute_category": "<one of the DisputeCategory values>",
  "confidence": "<high|medium|low>",
  "classification_reasoning": "<2-3 sentences explaining your classification>",
  "recommended_action": "<one of the RecommendedAction values>",
  "refund_pct": <0-100>,
  "host_penalty_pct": <0-100>,
  "requires_human_review": <true|false>,
  "human_review_reason": "<reason string or null>",
  "suggested_reply": "<warm, plain-spoken 2-3 paragraph reply to send to the user explaining what will happen. Short sentences, no jargon, no em dashes, and write the brand as lowercase thrml>"
}`

  const resolved = await resolveSkillText({
    skill: "disputes",
    system: systemPrompt,
    prompt: userPrompt,
    maxTokens: MAX_TOKENS,
    claude: async () => {
      const response = await client.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: userPrompt }],
        system: systemPrompt,
      })
      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => (b as { type: "text"; text: string }).text)
        .join("")
      return {
        text,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        stopReason: response.stop_reason ?? undefined,
      }
    },
  })
  const rawText = resolved.text
  const cleaned = extractJsonObject(rawText)

  let parsed: Omit<ClassificationResult, "refund_amount" | "raw_response">
  try {
    parsed = JSON.parse(cleaned) as Omit<ClassificationResult, "refund_amount" | "raw_response">
  } catch {
    const fallback = applySafetyOverride(
      booking,
      {
        dispute_category: "unclear",
        confidence: "low",
        classification_reasoning:
          resolved.stopReason === "max_tokens"
            ? "The agent's answer was cut off before it finished, so a person needs to review this ticket."
            : "The agent's answer wasn't readable, so a person needs to review this ticket.",
        recommended_action: "flag_for_human",
        refund_pct: 0,
        host_penalty_pct: 0,
        requires_human_review: true,
        human_review_reason:
          resolved.stopReason === "max_tokens"
            ? "Agent reply hit the length limit (stop_reason max_tokens)."
            : "Agent reply was not valid JSON.",
        suggested_reply: `Hi ${ticket.name}, thank you for reaching out. We're reviewing your request and will follow up shortly.`,
      },
      ticket.name
    )

    const refund_amount =
      Math.round((booking.total_charged * (fallback.refund_pct ?? 0)) / 100 * 100) / 100

    return {
      ...fallback,
      refund_amount,
      raw_response: rawText,
    }
  }

  const overridden = applySafetyOverride(booking, parsed, ticket.name)

  const refund_amount =
    Math.round((booking.total_charged * (overridden.refund_pct ?? 0)) / 100 * 100) / 100

  return {
    ...overridden,
    refund_pct: overridden.refund_pct ?? 0,
    host_penalty_pct: overridden.host_penalty_pct ?? 0,
    refund_amount,
    requires_human_review: overridden.requires_human_review ?? false,
    human_review_reason: overridden.human_review_reason ?? null,
    raw_response: rawText,
  }
}
