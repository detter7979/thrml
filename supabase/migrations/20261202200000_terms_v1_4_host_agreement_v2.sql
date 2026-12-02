-- Publish Terms of Service v1.4 and Host Agreement host-v2.0-2026-12.
-- Terms: host ID before publishing (5.1), payout timing, holds and recovery (5.4), Host Agreement
-- link (5.5), alcohol/drugs and group rules (6.1), damage via resolution process (6.3), service
-- fee (8.1), the three cancellation policies replace the conflicting 48-hour rule (8.3),
-- rescheduling (8.4), suspension notice and 30-day review (19).
-- Host Agreement: full rewrite of the one-paragraph host-v1.1 into 19 sections plus the
-- founding host addendum. Both pending attorney review on Dec 8, 2026.
-- Keep in sync with src/lib/legal/terms-of-service-body.ts, fallback-content.ts and LEGAL_VERSIONS.
begin;

insert into public.legal_documents (doc_type, version, title, body, effective_at, is_active)
select 'terms_of_service', 'v1.4', title, $legal$Please read these Terms of Service carefully before using the thrml platform. By accessing or using our services, you agree to be bound by these terms.

1. About thrml
thrml LLC ("we," "us," or "our") operates an online peer-to-peer marketplace that connects independent wellness space owners ("Hosts") with individuals seeking access to private wellness experiences ("Guests"), including but not limited to saunas, cold plunge tubs, infrared light therapy, float tanks, contrast therapy, PEMF therapy, hyperbaric chambers, and halotherapy spaces. thrml is a technology platform and marketing service - we do not own, operate, manage, or control any of the wellness spaces listed on our platform.

2. Acceptance of Terms
By creating an account, listing a space, making a booking, or otherwise using the thrml platform, website, or mobile application, you confirm that you have read, understood, and agree to these Terms of Service, our Privacy Policy, and any additional guidelines or policies posted on the platform. If you do not agree, you must not use the platform.
These Terms apply to all users, including Guests, Hosts, and visitors.

3. Eligibility
You must be at least 18 years of age to use the thrml platform. By using our services you represent and warrant that:
You are at least 18 years old
You have the legal capacity to enter into a binding contract
You are not prohibited from using the platform under applicable law
All information you provide is accurate and current

4. The thrml Platform - Marketplace Role
thrml provides technology infrastructure, booking tools, payment processing facilitation, and marketing services. thrml acts solely as a marketplace intermediary and is not a party to any agreement between a Host and a Guest. Specifically:
thrml does not own, manage, or inspect any listed wellness spaces
thrml does not employ Hosts and is not responsible for their conduct
thrml does not guarantee the quality, safety, suitability, or legality of any listing
thrml is not responsible for any personal injury, property damage, or loss arising from a booking
The contract for the provision of a wellness experience is formed directly between the Host and Guest. thrml's role is limited to facilitating the transaction and providing platform services.

5. Host Terms
5.1 Listing Requirements
By creating a listing on thrml, Hosts represent and warrant that:
You have the legal right to offer the described space and services
The space complies with all applicable local, state, and federal laws, permits, and zoning requirements
All descriptions, photos, amenities, pricing, and availability are accurate and not misleading
You maintain any required business licenses, health permits, or certifications
The space is safe, clean, and properly maintained at all times
You will provide the agreed access code or entry method to confirmed Guests
You have completed identity verification through thrml's payments partner before your listing is published

5.2 Host Responsibilities
Hosts are solely responsible for:
The safety and condition of their wellness space
Compliance with applicable health, safety, and zoning regulations
Maintaining valid liability insurance appropriate for hosting paid guests, as described in the Host Agreement. Hosts warrant that such coverage is in place when they list and remains in place for as long as their listing is available for booking. thrml reserves the right to request proof of coverage at any time, and any false warranty, lapse in coverage, or failure to provide requested proof is grounds for immediate listing suspension or removal.
Responding to Guest inquiries and messages in a timely manner
Honoring confirmed bookings
Managing their own tax obligations arising from hosting income, except any taxes thrml is required by law to collect and pay on bookings

5.3 Prohibited Listings
Hosts may not list spaces that:
Are not legally owned or authorized for short-term rental or hosting
Contain false, misleading, or inaccurate information
Violate any applicable law or regulation
Present known health or safety hazards

5.4 Host Payouts
Hosts receive payment through Stripe Connect. thrml deducts the host fee shown in the Host dashboard from each payout. Hosts are responsible for completing Stripe's identity verification and onboarding requirements before receiving payouts. thrml is not responsible for delays caused by Stripe's verification processes or banking systems.
thrml collects payment from the Guest at booking and releases the Host's payout, less the host fee, approximately 24 hours after the session ends. thrml may hold a payout while a support request, incident report, chargeback or account review related to the booking is open, and will release it, or the portion not refunded to the Guest, once the matter is resolved, and in any case within 60 days unless the law or a payment network requires longer. If thrml refunds a Guest after a payout has been released, or a Guest wins a chargeback, thrml may recover the Host's proportional share from the Host's Stripe account or future payouts.

5.5 Host Agreement
Hosts must also accept the thrml Host Agreement when they create a listing. If the Host Agreement and these Terms conflict on a hosting matter, the Host Agreement controls.

6. Guest Terms
6.1 Booking and Access
By making a booking, Guests agree to:
Use the wellness space only for its stated purpose and within the booked time window
Treat the space and any equipment with care and respect
Follow all Host-provided instructions, protocols, and access requirements
Arrive and depart within the booked time slot
Not exceed the stated maximum guest capacity
Not bring unauthorized guests
Not use the wellness space while under the influence of alcohol or drugs
Make sure everyone in their group has read the booking's safety terms and waiver and is at least 18 years old

6.2 Health Responsibility
Guests acknowledge that wellness modalities such as sauna, cold plunge, infrared therapy, float tanks, hyperbaric oxygen therapy, and related services carry inherent physical risks. By booking through thrml, Guests represent that they:
Are in suitable physical health to participate in the selected wellness activity
Have consulted a licensed medical professional if they have any health conditions, are pregnant, or have concerns about participation
Assume full personal responsibility for any health-related outcomes
See the Disclaimers section of this document for further detail.

6.3 Property Damage
Guests are responsible for any damage caused to a Host's space or equipment during their booking. thrml may help the Host recover documented damages through its resolution process described in §8.

7. Disclaimers

7.1 No Medical Advice
thrml is a marketplace for access to wellness spaces. thrml is not a healthcare provider, medical practice, or wellness practitioner, and nothing on the platform — including listing descriptions, Host communications, or any content provided by thrml — constitutes medical advice, diagnosis, or treatment. The wellness modalities offered through the platform (including sauna, cold plunge, infrared therapy, float tanks, contrast therapy, PEMF therapy, hyperbaric chambers, and halotherapy) are not intended to diagnose, treat, cure, or prevent any disease or medical condition. Always seek the advice of a licensed physician or qualified health provider with any questions regarding a medical condition or before beginning any wellness activity, particularly if you are pregnant, nursing, have a cardiovascular condition, low or high blood pressure, a respiratory condition, are taking medication, or have any other health concern.

7.2 Assumption of Risk
You understand and acknowledge that wellness activities booked through the platform carry inherent risks, including but not limited to risks associated with extreme heat and cold exposure, dehydration, fainting, slips and falls, drowning or near-drowning in immersion environments, adverse reactions, and aggravation of pre-existing conditions. By booking and participating, you voluntarily assume all such risks, whether known or unknown. This assumption of risk is in addition to, and does not replace, any waiver you agree to at the time of a specific booking.

7.3 No Warranty
The platform and all listings are provided "as is" and "as available." To the maximum extent permitted by law, thrml disclaims all warranties, express or implied, including warranties of merchantability, fitness for a particular purpose, and non-infringement. thrml does not warrant that the platform will be uninterrupted, secure, or error-free, or that any listing is accurate, safe, lawful, or suitable for your needs. thrml does not endorse any Host or listing.

7.4 Third-Party Conduct
thrml is not responsible for the acts, omissions, conduct, or condition of any Host, Guest, or third party, or of any wellness space. Any dispute regarding a space or a session is between the Host and the Guest, subject to thrml's resolution process described in §8.

7.5 Health Data
Information you provide about your health is handled as described in our Privacy Policy and, for Washington and Nevada residents, our Consumer Health Data Privacy Policy.

8. Payments, Fees, and Refunds
8.1 Pricing
Pricing is set by Hosts and displayed on each listing. thrml adds a platform service fee at checkout which is shown transparently before payment is confirmed. The service fee is non-refundable except where these Terms say otherwise (for example, when a Host cancels).

8.2 Payment Processing
All payments are processed through Stripe. By making a payment you agree to Stripe's Terms of Service. thrml does not store credit card information.

8.3 Cancellations and Refunds
Cancellation and refund terms are determined by the Host's cancellation policy displayed on each listing. Each Host chooses one of the following policies:

Flexible: full refund of the booking subtotal if the Guest cancels at least 24 hours before the session start time; 50% if the Guest cancels within 24 hours.
Moderate: full refund of the booking subtotal if the Guest cancels at least 48 hours before the session start time; 50% if the Guest cancels within 48 hours.
Strict: full refund of the booking subtotal if the Guest cancels at least 72 hours before the session start time; no refund within 72 hours.
Under every policy: the service fee is not refunded when a Guest cancels; there is no refund for a no-show or once the session has started; and if the Host cancels, the Guest gets a full refund including the service fee.

In addition, thrml operates a resolution process that may issue full or partial refunds, account credits, or other remedies in cases including access failures, spaces materially not as described, billing errors, documented safety concerns, or Host non-compliance. Where a Guest reports a safety incident or injury, thrml's policy is to prioritize the Guest's wellbeing, which may include an immediate refund pending review. thrml reserves the right to resolve disputes in the Guest's or Host's favor at its reasonable discretion consistent with this policy.

8.4 Rescheduling
A Guest may move a confirmed booking to another available time up to 24 hours before the session. For listings that require Host approval, the Host must approve the new time. A rescheduled booking keeps the cancellation terms of the original session time: refunds are measured from the originally booked start time, not the new one.

9. Access Codes and Keyless Entry
Where a listing uses access codes for entry, thrml provides an automatically generated access code to the Guest upon booking confirmation. Guests must:
Keep access codes confidential and not share them with unauthorized individuals
Use access codes only for the booked session window
Report any access issues to the Host immediately
thrml is not responsible for access issues arising from Host-side technical failures, lock malfunctions, or code errors beyond our platform controls.

10. Marketing and Social Media Promotion
As part of thrml's marketplace services, we may promote Host listings across thrml's owned social media channels, email marketing, and digital advertising at our discretion. By listing on thrml, Hosts grant thrml a non-exclusive, royalty-free license to use listing photos, descriptions, and associated content for marketing purposes on behalf of the Host. Hosts may opt out of social media promotion by contacting hello@usethrml.com.
thrml does not guarantee any specific level of marketing exposure, bookings generated, or revenue from promotional activities.

11. Reviews
thrml allows Guests to submit reviews of Host spaces after a completed booking. By submitting a review, you agree that:
The review is based on your genuine first-hand experience
The review does not contain false, defamatory, or misleading statements
You grant thrml the right to display and moderate the review
thrml reserves the right to remove reviews that violate these terms or our community guidelines.

12. Intellectual Property
The thrml name, logo, platform design, and proprietary technology are owned by thrml and protected by applicable intellectual property laws. You may not use our brand assets, copy our platform design, or reproduce our content without prior written permission.
Host-submitted content (photos, descriptions) remains owned by the Host. Hosts grant thrml a license to use this content as described in Section 10.
Copyright. You may only post content you own or have permission to use. We respond to notices of alleged copyright infringement as described in our Copyright and DMCA Policy at usethrml.com/copyright, and we may suspend or terminate the accounts of users who repeatedly infringe the copyrights of others.

13. Prohibited Conduct
Users of the thrml platform may not:
Circumvent the platform by arranging bookings directly with Hosts or Guests to avoid platform fees
Submit false, fraudulent, or misleading information
Use the platform for any unlawful purpose
Harass, threaten, or harm other users
Attempt to reverse engineer, scrape, or interfere with the platform
Create multiple accounts for deceptive purposes

13A. Community Standards, Reporting and Blocking
Zero tolerance. thrml has zero tolerance for objectionable content and abusive users. You may not post, upload or send content, including listings, photos, reviews, profile details and messages, that is sexually explicit, hateful, discriminatory, harassing, threatening, violent, defamatory, misleading or illegal, or that exposes someone's private information.
Reporting. You can report any listing, review, message or user from within thrml. Reports are confidential: we don't tell the person who reported them.
Our response. We review reports within 24 hours. If content breaks these Terms, we may remove it and warn, suspend or permanently ban the account that posted it, without notice or refund of fees already earned by thrml. We may also act on content we find ourselves, without a report.
Blocking. You can block another user from a conversation. Once blocked, neither of you can message the other. Information needed for a booking that's already confirmed, such as access instructions, may still be sent. You can unblock someone at any time.
Emergencies. Reporting in thrml is not an emergency service. If anyone is in danger, call 911 first.

14. Limitation of Liability
TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, thrml LLC AND ITS OFFICERS, DIRECTORS, EMPLOYEES, AND AGENTS SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES ARISING OUT OF OR RELATED TO YOUR USE OF THE PLATFORM, ANY BOOKING, OR ANY WELLNESS ACTIVITY, EVEN IF thrml LLC HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
thrml LLC's total aggregate liability to any user for any claim arising out of or related to these Terms or use of the platform shall not exceed the greater of (a) the total fees paid by you to thrml in the twelve months preceding the claim, or (b) one hundred US dollars ($100).
Nothing in this section limits or excludes liability that cannot be limited or excluded under applicable law, including liability for gross negligence, willful misconduct, or personal injury caused by a Party's own gross negligence or willful misconduct.

15. Indemnification
You agree to indemnify, defend, and hold harmless thrml LLC and its officers, directors, employees, and agents from and against any claims, liabilities, damages, losses, and expenses, including reasonable legal fees, arising out of or in any way connected with: (a) your access to or use of the platform; (b) your listing or booking of a wellness space; (c) your violation of these Terms; or (d) your violation of any applicable law or third-party rights.

16. Dispute Resolution
Any disputes arising out of or relating to these Terms or the thrml platform shall first be addressed through good faith negotiation. If unresolved, disputes shall be submitted to binding arbitration under the rules of the American Arbitration Association, conducted in Washington. You waive any right to a jury trial or class action proceeding.

17. Governing Law
These Terms shall be governed by and construed in accordance with the laws of the State of Washington, without regard to conflict of law principles.

18. Modifications
thrml reserves the right to modify these Terms at any time. We will notify users of material changes via email or prominent notice on the platform. Continued use of the platform after changes are posted constitutes acceptance of the revised Terms.

19. Termination
thrml reserves the right to suspend or terminate any user account at its sole discretion for violations of these Terms or conduct deemed harmful to the platform or its users. We may suspend or terminate your account immediately if you break section 13 or 13A, including after a report by another user.
When we suspend or terminate an account we will tell you by email and, unless the law or safety requires otherwise, explain how to ask for a review. You may request a review within 30 days. While an account is suspended, its listings are hidden, pending payouts may be held, and existing bookings are reviewed individually.

20. Severability
If any provision of these Terms is held invalid or unenforceable by a court of competent jurisdiction, that provision shall be modified to the minimum extent necessary to make it enforceable, or if it cannot be so modified, severed, and the remaining provisions shall continue in full force and effect.

21. Force Majeure
thrml shall not be liable for any failure or delay in performance resulting from causes beyond its reasonable control, including but not limited to acts of God, natural disasters, power or internet failures, third-party service outages, labor disputes, or governmental actions.

22. Contact
For questions about these Terms of Service, contact us at: hello@usethrml.com$legal$, '2026-12-02T00:00:00Z', false
from public.legal_documents where doc_type = 'terms_of_service' and is_active;
update public.legal_documents set is_active = false where doc_type = 'terms_of_service' and is_active;
update public.legal_documents set is_active = true where doc_type = 'terms_of_service' and version = 'v1.4';

insert into public.legal_documents (doc_type, version, title, body, effective_at, is_active)
select 'host_terms', 'host-v2.0-2026-12', 'Host Agreement', $legal$## 1. About this Agreement

1.1 This Host Agreement ("Agreement") is between THRML LLC, a Washington limited liability company ("thrml", "we", "us"), and you, the person who lists a space on thrml ("Host", "you").

1.2 This Agreement adds to thrml's [Terms of Service](/legal/terms) and [Privacy Policy](/privacy), which also apply to you. If this Agreement and the Terms of Service conflict on a matter about hosting, this Agreement controls.

1.3 You accept this Agreement when you tick the acceptance box while creating a listing. We record the version you accepted and when.

## 2. Your relationship with thrml

2.1 You are an independent host. You are not an employee, agent, partner or joint venturer of thrml. You decide whether, when and at what price to make your space available, and how to run your sessions, within this Agreement.

2.2 thrml provides a marketplace: listing tools, booking, messaging and payment processing through our payments partner. thrml does not own, operate, inspect or control your space, and is not a party to the arrangement between you and your guest except as described in this Agreement and the Terms.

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
- Not allow more guests than your listed capacity.

## 7. Insurance

7.1 While your listing is active you must carry liability insurance appropriate for hosting paid guests, covering bodily injury and property damage to guests at your property. We recommend limits of at least $1,000,000 per occurrence. Most homeowner's policies exclude business use, so you may need a home business endorsement, a separate policy or an umbrella that covers hosting.

7.2 You must give us proof of coverage whenever we ask, and tell us within 2 business days if your coverage lapses, is cancelled or changes materially. We may pause your listing until you provide current proof.

7.3 thrml does not provide insurance for hosts or guests. Any insurance thrml carries for itself does not replace yours and may not cover you.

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

11.3 Our payments partner may issue tax forms (such as a 1099-K) and may ask you for tax information to do so.

## 12. Guests, conduct and damage

12.1 You may refuse entry, or end a session early, if guests exceed the booked number or listed capacity, appear intoxicated, or behave in a way that puts people or property at risk. Tell thrml through the app as soon as you can, and we'll decide any refund under our resolution process.

12.2 If a guest damages your property, report it through thrml within 48 hours of the session with photos and a description. thrml will review it under our resolution process.

12.3 You may not discriminate against guests on the basis of race, color, religion, national origin, sex, sexual orientation, gender identity, disability, age, marital status or any other characteristic protected by law. You may set house rules that apply equally to everyone.

## 13. Incidents

13.1 If anyone needs urgent help, call 911 first.

13.2 Report any injury, medical event, fire, or other safety incident during or right after a session to thrml through the app or at hello@usethrml.com within 24 hours. Keep any related photos, messages and records, and cooperate with thrml's review and with any insurer.

13.3 Don't admit fault or promise payment on thrml's behalf.

## 14. Guest privacy

14.1 Use guest names, contact details and messages only to host the booking. Don't share them or add guests to marketing lists without their consent.

14.2 No cameras, microphones or other recording devices inside the sauna, changing areas or bathrooms, ever. Any other recording device that covers areas guests use must be disclosed in your listing.

## 15. Indemnity

You will defend, indemnify and hold harmless thrml and its members, officers and agents from claims, losses, damages and costs (including reasonable legal fees) arising from your space or equipment, your hosting, your acts or omissions, your breach of this Agreement or the Terms, or your violation of law or anyone's rights, except to the extent caused by thrml's own gross negligence or willful misconduct.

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

A.3 The founding host rate is personal to you and your current listing, and ends early if your account is suspended for breaking this Agreement. thrml may end the program for new hosts at any time without affecting a founding host's remaining window.$legal$, '2026-12-02T00:00:00Z', false
from public.legal_documents where doc_type = 'host_terms' and is_active;
update public.legal_documents set is_active = false where doc_type = 'host_terms' and is_active;
update public.legal_documents set is_active = true where doc_type = 'host_terms' and version = 'host-v2.0-2026-12';

do $check$
declare t text; h text;
begin
  select body into t from public.legal_documents where doc_type = 'terms_of_service' and is_active and version = 'v1.4';
  select body into h from public.legal_documents where doc_type = 'host_terms' and is_active and version = 'host-v2.0-2026-12';
  if t is null or h is null or strpos(t, '8.4 Rescheduling') = 0 or strpos(t, '48 hours of the session start time: no refund') > 0
     or strpos(h, 'Founding Host Addendum') = 0 then
    raise exception 'Legal update did not apply cleanly; nothing published';
  end if;
end
$check$;

commit;
