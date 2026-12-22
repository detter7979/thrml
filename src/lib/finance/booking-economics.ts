import type { BookingEconomicsRow } from "@/lib/finance/types"

function num(value: number | string | null | undefined) {
  return Number(value ?? 0)
}

/** Cash platform take after credits: what guest paid minus host transfer. */
export function cashPlatformTakeCents(row: BookingEconomicsRow) {
  const guestPaidCents = Math.round(num(row.total_charged) * 100)
  const hostPayoutCents = Math.round(num(row.host_payout) * 100)
  return Math.max(0, guestPaidCents - hostPayoutCents)
}

/** Fee-based platform take before credits (guest + host fees). */
export function grossPlatformTakeCents(row: BookingEconomicsRow) {
  const guestFee = num(row.guest_fee) || num(row.service_fee)
  let hostFee = num(row.host_fee)
  if (hostFee <= 0 && num(row.subtotal) > 0 && num(row.host_payout) > 0) {
    hostFee = Math.max(0, num(row.subtotal) - num(row.host_payout))
  }
  if (guestFee > 0 || hostFee > 0) {
    return Math.round((guestFee + hostFee) * 100)
  }
  return cashPlatformTakeCents(row)
}

export function promoCreditsAppliedCents(row: BookingEconomicsRow) {
  return Math.max(0, Math.round(num(row.referral_credit_applied_cents)))
    + Math.max(0, Math.round(num(row.user_credit_applied_cents)))
}

export function dollarsFromCents(cents: number) {
  return Math.round(cents) / 100
}

/**
 * How much of a refund comes out of the host's share, in cents. A refund is mostly the host's
 * money: their payout shrinks in proportion to what the guest got back (same rule as
 * computeHostPayoutCents in lib/payouts), and thrml covers the rest.
 *
 * Pass what was refunded before this refund too, so several partial refunds never take back more
 * than the host was owed.
 */
export function hostShareOfRefundCents(row: BookingEconomicsRow, refundCents: number, priorRefundCents = 0) {
  const hostPayoutCents = Math.round(num(row.host_payout) * 100)
  const guestFee = num(row.service_fee) || num(row.guest_fee)
  const baseCents = Math.round((num(row.total_charged) - guestFee) * 100)
  if (hostPayoutCents <= 0 || baseCents <= 0) return 0
  const takenBack = (refunded: number) => Math.round(hostPayoutCents * Math.min(1, Math.max(0, refunded) / baseCents))
  return takenBack(priorRefundCents + refundCents) - takenBack(priorRefundCents)
}
