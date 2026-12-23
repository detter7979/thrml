import { hostSpaceTypesSentence } from "@/lib/host/host-funnel"
import { supportResponseTime } from "@/lib/support"

export type FaqItem = { question: string; answer: string }
export type FaqSection = { title: string; items: FaqItem[] }

type FaqInput = {
  guestFeePercent: number
  hostFeePercent: number
  /** Guests can't book yet. */
  preLaunch: boolean
  /** "January 14" */
  launchLabel: string
  saunasOnly: boolean
}

/**
 * The /faq page. Fees, the launch date and space types come from settings so the answers can't
 * drift from what the site does. When a policy changes, also check the Support guide
 * (app/(main)/support), the host landing FAQ and the Terms.
 */
export function buildFaqSections(input: FaqInput): FaqSection[] {
  const space = input.saunasOnly ? "sauna" : "space"
  const hostKeeps = 100 - input.hostFeePercent

  return [
    {
      title: "Booking",
      items: [
        {
          question: "What is thrml?",
          answer: `thrml is a marketplace for booking a private ${space} at someone's home, by the session. There are no memberships and no front desk. Hosts are independent, and thrml handles the booking, payment and support.`,
        },
        {
          question: "Where and when can I book?",
          answer: input.preLaunch
            ? `We're starting in the Seattle area, and bookings open ${input.launchLabel}. Until then you can browse, save the ones you like and leave your email on the home page to hear when bookings open.`
            : "We're open in the Seattle area, with more cities planned. The Explore page shows what's available near you.",
        },
        {
          question: `How do I book a ${space}?`,
          answer:
            "Pick a listing, choose a date and time, and pay at checkout. Some hosts confirm instantly. Others approve each request: your card is held until they answer, and you're not charged if they decline or don't reply in time.",
        },
        {
          question: "How do I get in?",
          answer:
            "Each listing says how entry works, such as a door code, a lockbox or the host meeting you. We email you the details before your session, usually the day before, or soon after you book if it's sooner than that. You'll see the full address once your booking is confirmed.",
        },
        {
          question: "What does it cost to book?",
          answer: `Hosts set their own prices. thrml adds a ${input.guestFeePercent}% service fee, and you see the total before you pay.`,
        },
        {
          question: "Who can come with me?",
          answer:
            "You choose the number of guests when you book, up to the limit on the listing. Everyone must be 18 or older and should read the safety terms and waiver first.",
        },
      ],
    },
    {
      title: "Changes and refunds",
      items: [
        {
          question: "What is the cancellation policy?",
          answer:
            "Each host picks one of three policies, shown on the listing before you pay. Flexible gives a full refund up to 24 hours before the session, and Moderate up to 48 hours. After that, both refund 50%. Strict gives a full refund up to 72 hours before, and nothing after that. The service fee isn't refunded when you cancel, and there's no refund for a no-show.",
        },
        {
          question: "What if the host cancels?",
          answer:
            "You get everything back, including the service fee. Refunds usually take 5 to 10 business days to reach your card.",
        },
        {
          question: "Can I move my booking to another time?",
          answer:
            "Yes, up to 24 hours before the session, for the same length and price. If the host approves bookings by request, they also approve the new time. Refunds are still based on your original session time.",
        },
      ],
    },
    {
      title: "Safety and trust",
      items: [
        {
          question: "What does the Verified Host badge mean?",
          answer:
            "The host has verified a government-issued ID through Stripe, our payments partner. It confirms who they are. It doesn't mean thrml has inspected the space, so read the listing and message the host with any questions. Our Disclaimers page has more detail.",
        },
        {
          question: "What if something goes wrong during my session?",
          answer:
            "If anyone is in danger, call 911 first. For anything else, message your host, then contact us through the Support page. If you report an injury or a safety problem, a person reviews it.",
        },
      ],
    },
    {
      title: "Hosting",
      items: [
        {
          question: input.saunasOnly ? "Can I list my sauna?" : "Can I list my space?",
          answer: `Yes. ${hostSpaceTypesSentence(input.saunasOnly)} Start on the Become a Host page. We review every listing, and you verify your ID before it goes live.`,
        },
        {
          question: "What does hosting cost?",
          answer: `Listing is free. thrml keeps a ${input.hostFeePercent}% host fee from each booking, so you keep ${hostKeeps}% of your price.`,
        },
        {
          question: "When do hosts get paid?",
          answer:
            "We release your payout about 24 hours after the session ends, and Stripe then sends it to your bank. If there's an open support request about the booking, we may hold the payout until it's resolved.",
        },
        {
          question: "Do hosts need insurance?",
          answer:
            "Yes. You need liability insurance that covers paying guests, with a limit of at least $500,000 per occurrence. You confirm this when you list, and we may ask for proof at any time. Most homeowner's policies exclude business use, so check with your insurer. thrml doesn't provide insurance for hosts or guests.",
        },
      ],
    },
    {
      title: "Help",
      items: [
        {
          question: "How do I contact support?",
          answer: `Send a request from the Support page or email hello@usethrml.com. We reply to safety, access and payment issues ${supportResponseTime("urgent")}, and to everything else ${supportResponseTime("normal")}.`,
        },
      ],
    },
  ]
}
