import { LEGAL_VERSIONS } from "@/lib/legal-config"
import { TERMS_OF_SERVICE_BODY } from "@/lib/legal/terms-of-service-body"

export type LegalDocumentContent = {
  title: string
  version: string
  effectiveAt: string
  body: string
}

export type LegalDocTypeKey =
  | "privacy_policy"
  | "consumer_health_data_policy"
  | "terms_of_service"
  | "host_terms"

const PRIVACY_BODY = `This Privacy Policy explains how thrml LLC collects, uses, shares, and protects your personal information when you use our platform.

1. Information We Collect
When you create an account or use our platform, we collect name, email, phone, profile photo, payment information (via Stripe), listing details, messages, and reviews. We also collect device/browser data, usage patterns, booking history, and cookies when you consent.

2. How We Use Your Information
We use your information to operate the platform, process bookings and payments, send confirmations, facilitate communication, respond to support requests, detect fraud, comply with legal obligations, and improve our services.

3. How We Share Your Information
We share limited information between Hosts and Guests for bookings. We use service providers (Stripe, Supabase, Vercel, email providers, analytics with consent). We do not sell personal data for money. Advertising technologies may constitute "sharing" under CPRA — you may opt out via Cookie Settings.

4. Cookies and Tracking
You can manage analytics and advertising cookies via Cookie Settings in the footer. Declining stops Google Analytics and the Meta Pixel from loading.

5. Data Retention
Account data is deleted within 30 days of account deletion. Booking and transaction records may be retained up to 7 years for legal compliance.

6. Your Rights
Depending on your location you may have rights to access, correct, delete, or port your data. Submit a request at usethrml.com/privacy-request — we respond within 30 days.

7. California Privacy Rights (CCPA)
California residents may opt out of the sale or sharing of personal information via Cookie Settings or usethrml.com/privacy-request.

8. Contact
For privacy inquiries: hello@usethrml.com`

const CONSUMER_HEALTH_BODY = `Consumer Health Data Privacy Policy — thrml LLC (usethrml.com)

Effective for Washington residents and applicable where required by law.

1. Scope
This policy describes how thrml collects, uses, and shares Consumer Health Data as defined under the Washington My Health My Data Act (MHMDA) and similar laws. Consumer Health Data includes information that identifies a consumer's past, present, or future physical or mental health status, including wellness-service preferences and booking patterns tied to health-related activities.

2. What We Collect
We may collect wellness-service booking history, session waivers, health-related disclaimers you acknowledge, and information you provide about fitness for wellness activities. We do not collect clinical medical records.

3. How We Use Consumer Health Data
We use this data solely to facilitate bookings, safety disclosures, waiver compliance, dispute resolution, and legal obligations. We do not use consumer health data for targeted advertising.

4. Sharing
We do not sell consumer health data. We share only as needed with service providers under contract, between Host and Guest for a confirmed booking, or as required by law.

5. Your Rights
Washington residents may request access, deletion, and withdrawal of consent for consumer health data processing at usethrml.com/privacy-request. We will respond within 30 days.

6. Advertising
thrml does not use consumer health data (including service type or wellness category) in Meta Pixel, Conversions API, or other advertising events.

7. Contact
hello@usethrml.com`

const TERMS_BODY = TERMS_OF_SERVICE_BODY

const HOST_TERMS_BODY = `## 1. About this Agreement

1.1 This Host Agreement ("Agreement") is between THRML LLC, a Washington limited liability company ("thrml", "we", "us"), and you, the person who lists a space on thrml ("Host", "you").

1.2 This Agreement adds to thrml's [Terms of Service](/legal/terms) and [Privacy Policy](/privacy), which also apply to you. If this Agreement and the Terms of Service conflict on a matter about hosting, this Agreement controls.

1.3 You accept this Agreement when you tick the acceptance box while creating a listing. We record the version you accepted and when.

## 2. Your relationship with thrml

2.1 You are an independent host. You are not an employee, agent, partner or joint venturer of thrml. You decide whether, when and at what price to make your space available, and how to run your sessions, within this Agreement.

2.2 thrml provides a marketplace: listing tools, booking, messaging and payment processing through our payments partner. thrml does not own, operate, inspect or control your space, and is not a party to the arrangement between you and your guest except as described in this Agreement and the Terms. You alone are responsible for the condition, safety, cleanliness and operation of your space, sauna and equipment, and for the sessions you host.

2.3 You may not say or imply that thrml employs you, inspects your space or certifies it as safe.

## 3. Who can host

3.1 You must be at least 18 and able to enter a binding contract.

3.2 You must own the property where the sauna is, or have the owner's written permission to host paying guests there, and any approval required by your lease, HOA or other property rules. We may ask you for proof at any time.

3.3 Before a listing is published you must verify your identity through our payments partner (currently Stripe Identity) and complete payout setup. thrml receives the result of the verification, not your ID documents.

3.4 One person or business per host account. You may not list on behalf of someone else unless we agree in writing.

## 4. Your listing

4.1 Your listing must be accurate and kept current, including the type of sauna (electric, wood-fired or infrared), its location, capacity, session lengths, amenities, access instructions, house rules and photos. Update it promptly when anything material changes.

4.2 You set your price, availability, maximum guests, session lengths, minimum booking notice, whether bookings are instant or need your approval, and a cancellation policy from the options thrml offers. While a listing has upcoming bookings, the location, sauna type, time slot length and cancellation policy are locked to protect those guests.

4.3 You own the photos and text you upload. You give thrml the license described in the Terms of Service to display them and to use them in thrml's marketing, social media and advertising. You can opt out of social media promotion by emailing hello@usethrml.com.

4.4 You promise that each listing describes your space, sauna and amenities as they will actually be at every booked session, and that your photos show the space as it is now. thrml relies on your listing and does not check it.

## 5. Following the law

5.1 You are responsible for making sure hosting paying guests at your property is lawful, including zoning and home occupation rules, business licenses your city requires, building, electrical and fire codes for the sauna and its installation, and any lease, HOA or insurance conditions.

5.2 thrml does not check these for you and does not give legal advice. If you are unsure, check with your city or a professional before listing.

## 6. Safety standards

You agree to meet these standards for every session:

- Keep the sauna, heater, electrical work, benches, doors and surrounding area in safe working order, and follow the manufacturer's instructions for installation, use and maintenance.
- Show a working thermometer, and a timer or clock, inside or right beside the sauna.
- Post sauna safety guidance where guests will see it, including session time limits, hydration and when to stop.
- Make drinking water available.
- Give guests the property address and nearest cross streets for emergency calls, and tell them where the first aid kit is.
- For wood-fired saunas: keep a working fire extinguisher within reach, maintain the clearances the manufacturer requires, and never leave guests to manage the fire unless your listing says so and you have shown them how.
- Clean the sauna and any shared areas between bookings.
- Make sure the space matches your listing when the guest arrives: clean, ready to use, and with the amenities you listed.
- Not allow more guests than your listed capacity.

## 7. Insurance

7.1 While your listing is active you must carry liability insurance that covers bodily injury and property damage to paying guests at your property, with limits of at least $500,000 per occurrence. We recommend $1,000,000. Most homeowner's policies exclude business use, so you may need a home business endorsement, a separate policy or an umbrella that covers hosting. If your insurer allows it, we encourage you to name THRML LLC as an additional insured.

7.2 You don't need to send proof of insurance to list. When you publish a listing, you confirm that this coverage is in place, that you have told your insurer you host paying guests, and that your policy covers it. thrml relies on that confirmation.

7.3 thrml may ask for proof of coverage, such as your policy's declarations page, at any time, including through random checks and after any incident, injury or damage report. Send it within 7 days of our request, or within 2 business days after an incident. Tell us within 2 business days if your coverage lapses, is cancelled or changes materially.

7.4 If you don't provide proof when we ask, or your coverage lapses, we may pause your listing and hold payouts for affected bookings until you do. Hosting without the coverage this section requires is a breach of this Agreement, and under section 15 you remain responsible for claims your insurance would have covered.

7.5 thrml does not provide insurance for hosts or guests. Any insurance thrml carries for itself does not replace yours and may not cover you. thrml does not currently offer a host protection program or guarantee, so your own insurance is what protects you when you host.

## 8. Bookings and access

8.1 You must honor every confirmed booking. For request-to-book listings, respond by the deadline shown (the earlier of 24 hours after the request or 1 hour before the session), or the request expires.

8.2 Give guests working access at the booked time, whether you are on site, nearby or use a code. Keep door and lockbox codes for the booked window only, and change shared codes regularly.

8.3 Communicate with guests through thrml's messaging for anything about the booking, so there is a record if something goes wrong.

8.4 Guests may reschedule up to 24 hours before a session. For request-to-book listings, you approve or decline the new time.

## 9. When you cancel

9.1 If you cancel a confirmed booking, the guest gets a full refund including thrml's service fee.

9.2 Host cancellations hurt guests, so thrml may suspend or remove a listing after repeated cancellations. We won't count a cancellation made for a documented safety reason or an emergency outside your control.

## 10. Fees and payouts

10.1 thrml charges you a host fee of 20% of each booking subtotal, deducted from your payout. Guests also pay thrml a separate service fee. Fees are shown in your dashboard and may change with 30 days' notice; changes don't affect bookings already confirmed.

10.2 Guests pay thrml at booking. We release your payout, less the host fee, through our payments partner about 24 hours after the session ends. Your bank's timing after that is outside our control.

10.3 We may hold a payout while a support request, incident report, chargeback or account review about that booking is open, or while your account is restricted. We release it, or the part not refunded to the guest, when the matter is resolved, and within 60 days unless the law or a payment network requires longer.

10.4 If a guest is refunded after your payout was released, or a guest wins a chargeback, we may recover your proportional share by reversing the transfer in your payments account or deducting it from future payouts. We won't recover your share of a goodwill refund thrml chooses to give a guest after a safety report unless the review finds you were at fault.

10.5 All booking payments must go through thrml. You may not ask for or accept payment from a thrml guest outside the platform, including for extra time, extra guests or add-ons, for 12 months after their booking.

## 11. Taxes

11.1 You are responsible for taxes on your hosting income and for any tax, license or permit your city or state requires of you.

11.2 If the law requires thrml to collect and pay sales or other taxes on bookings, we will add them at checkout and pay them, and tell you.

11.3 thrml, through our payments partner, may issue tax forms (such as a 1099-K) and may ask you for tax information to do so.

## 12. Guests, conduct and damage

12.1 You may refuse entry, or end a session early, if guests exceed the booked number or listed capacity, appear intoxicated, or behave in a way that puts people or property at risk. Tell thrml through the app as soon as you can, and we'll decide any refund under our resolution process.

12.2 If a guest damages your property, report it through thrml within 7 days of the session with photos and a description. thrml will review it under our resolution process.

12.3 You may not discriminate against guests on the basis of race, color, religion, national origin, sex, sexual orientation, gender identity, disability, age, marital status or any other characteristic protected by law. You may set house rules that apply equally to everyone.

## 13. Incidents

13.1 If anyone needs urgent help, call 911 first.

13.2 Report any injury, medical event, fire, or other safety incident during or right after a session to thrml through the app or at hello@usethrml.com within 24 hours. Keep any related photos, messages and records, and cooperate with thrml's review and with any insurer.

13.3 Don't admit fault or promise payment on thrml's behalf.

## 14. Guest privacy

14.1 Use guest names, contact details and messages only to host the booking. Don't share them or add guests to marketing lists without their consent.

14.2 No cameras, microphones or other recording devices inside the sauna, changing areas or bathrooms, ever. Any other recording device that covers areas guests use must be disclosed in your listing.

## 15. Indemnity

You will defend, indemnify and hold harmless thrml and its members, officers and agents from claims, losses, damages and costs (including reasonable legal fees) arising from your space or equipment (including claims by guests, or anyone they bring, for bodily injury, illness, death or property damage), your hosting, your acts or omissions, your breach of this Agreement or the Terms, or your violation of law or anyone's rights, except to the extent caused by thrml's own gross negligence or willful misconduct. You will cooperate with thrml and its insurers in the defense of any claim, thrml may choose its own counsel, and you won't settle a claim that affects thrml without our written consent.

## 16. Limits on thrml's liability to you

The limitation of liability in the Terms of Service applies to this Agreement. thrml is not liable for lost bookings or income caused by outages, payment partner delays, or our removal of a listing under this Agreement.

## 17. Suspension and removal

17.1 We may pause or remove a listing, hold payouts, or suspend or close your account if you break this Agreement or the Terms, your insurance or identity verification lapses, we receive a credible safety report, or we reasonably believe it's needed to protect guests, other hosts or thrml.

17.2 A person at thrml makes every suspension decision and records the reason. We will tell you by email and, unless the law or safety requires otherwise, explain how to ask for a review. You may request a review within 30 days.

17.3 While suspended, your listings are hidden, unpaid payouts may be held, and upcoming bookings are reviewed one by one. Guests affected by a removal get refunds under the Terms.

## 18. Leaving thrml

18.1 You can unpublish your listing or close your account at any time. You must still honor confirmed bookings, or cancel them under section 9.

18.2 Sections 10.4, 11, 13, 14, 15, 16 and 19 continue after you leave.

## 19. Changes and general terms

19.1 We may update this Agreement. We'll tell you at least 14 days before material changes take effect, and may ask you to accept the new version before you can accept new bookings.

19.2 Governing law, dispute resolution, severability and notices follow the Terms of Service.

19.3 Questions: hello@usethrml.com.

## Founding Host Addendum

A.1 The first 3 hosts thrml invites to the founding host program pay a host fee of 10% instead of 20%.

A.2 The 90-day window starts when a guest first pays for one of your bookings. The reduced fee applies to bookings made before the window ends. After that, the standard host fee applies automatically.

A.3 The founding host rate is personal to you and your current listing, and ends early if your account is suspended for breaking this Agreement. thrml may end the program for new hosts at any time without affecting a founding host's remaining window.`

export const LEGAL_FALLBACK: Record<LegalDocTypeKey, LegalDocumentContent> = {
  privacy_policy: {
    title: "Privacy Policy",
    // Fallback text is the original v1.0; v1.1 lives in legal_documents.
    version: "v1.0",
    effectiveAt: "2026-03-01T00:00:00.000Z",
    body: PRIVACY_BODY,
  },
  consumer_health_data_policy: {
    title: "Consumer Health Data Privacy Policy",
    version: "v1.0-2026-03",
    effectiveAt: "2026-03-01T00:00:00.000Z",
    body: CONSUMER_HEALTH_BODY,
  },
  terms_of_service: {
    title: "Terms of Service",
    version: LEGAL_VERSIONS.TERMS,
    effectiveAt: "2026-12-02T00:00:00.000Z",
    body: TERMS_BODY,
  },
  host_terms: {
    title: "Host Agreement",
    version: LEGAL_VERSIONS.HOST_AGREEMENT,
    effectiveAt: "2026-12-02T00:00:00.000Z",
    body: HOST_TERMS_BODY,
  },
}
