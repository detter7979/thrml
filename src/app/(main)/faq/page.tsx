import type { Metadata } from "next"

import { getPlatformFeePercentsCached } from "@/lib/fees-server"
import { buildFaqSections } from "@/lib/help/faq-content"
import { guestLaunchLabel, isGuestPreLaunch, isSaunasOnlyLaunch } from "@/lib/launch-config"

export const revalidate = 3600

export const metadata: Metadata = {
  title: "FAQs | Frequently Asked Questions",
  description: "Answers to common questions about booking a private sauna, cancellations, refunds, entry and hosting on thrml.",
  alternates: { canonical: "https://usethrml.com/faq" },
}

export default async function FAQPage() {
  const fees = await getPlatformFeePercentsCached()
  const sections = buildFaqSections({
    guestFeePercent: fees.guestFeePercent,
    hostFeePercent: fees.hostFeePercent,
    preLaunch: isGuestPreLaunch(),
    launchLabel: guestLaunchLabel(),
    saunasOnly: isSaunasOnlyLaunch(),
  })

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.flatMap((section) =>
      section.items.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      }))
    ),
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <main className="mx-auto max-w-3xl px-4 py-16 md:px-8 md:py-24">
        <h1 className="font-serif text-4xl text-[#1A1410] md:text-5xl">Frequently asked questions</h1>
        <div className="mt-12 space-y-14">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-sm font-medium tracking-wide text-[#7A6A5D]">{section.title}</h2>
              <div className="mt-6 space-y-8">
                {section.items.map((faq) => (
                  <div key={faq.question} className="border-b border-[#E7DED3] pb-8">
                    <h3 className="font-serif text-xl text-[#1A1410]">{faq.question}</h3>
                    <p className="mt-3 text-[15px] leading-relaxed text-[#5D4D41]">{faq.answer}</p>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </>
  )
}
