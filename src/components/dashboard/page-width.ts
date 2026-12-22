/**
 * Outer container for dashboard tabs, so every tab lines up the same way on wide screens.
 *  wide:   every dashboard tab (Overview, Bookings, My listings, Earnings, Saved, Referrals,
 *          Account, Help requests, Templates): 1152px max
 *  narrow: 768px max, for a future tab that is a single column of text
 * Same padding everywhere: 16px sides on phones, 32px from md up; 24px top on phones, 32px from md up.
 * Messages keeps its own full-height layout.
 */
export const DASHBOARD_PAGE = {
  wide: "mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8",
  narrow: "mx-auto w-full max-w-3xl px-4 py-6 md:px-8 md:py-8",
} as const
