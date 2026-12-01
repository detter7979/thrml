import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components"
import * as React from "react"

/** Brand tokens (tailwind `brand` + `warm`) */
export const THRML_EMAIL_COLORS = {
  orange: "#C75B3A",
  orangeDark: "#B04E30",
  orangeLight: "#FFE8DC",
  cream: "#FFF5F0",
  warmBg: "#F7F3EE",
  ink: "#1A1410",
  body: "#3E3329",
  muted: "#7A6355",
  border: "#EDE8E2",
  white: "#FFFFFF",
  /** Onboarding-style tokens: eyebrow, outlined cards, ink buttons. */
  eyebrow: "#A8472B",
  line: "#DDD4C8",
  text: "#5A4A3F",
} as const

/** Header art: the app's onboarding illustrations, exported as JPEGs on a cream ground. */
export type EmailArt = "intro" | "experience" | "choose"
const ART: Record<EmailArt, { file: string; width: number; height: number; alt: string }> = {
  intro: { file: "email-art-intro.jpg", width: 1120, height: 747, alt: "A home with a backyard sauna" },
  experience: { file: "email-art-experience.jpg", width: 1120, height: 747, alt: "A booked session beside a glowing sauna" },
  choose: { file: "email-art-choose.jpg", width: 1120, height: 563, alt: "A sauna beside a home" },
}

/** Dark palette: warm charcoal surfaces, cream text; the orange brand band and buttons stay. */
export const THRML_EMAIL_DARK = {
  bg: "#14100D",
  card: "#1E1915",
  panel: "#2A221C",
  border: "#3A2F27",
  ink: "#F5EFE8",
  text: "#D9CFC5",
  muted: "#A8988A",
  accent: "#E8845F",
} as const

/**
 * Dark mode. Apple Mail, iOS Mail and Outlook for Mac follow prefers-color-scheme; Outlook.com
 * marks dark mode with [data-ogsc]/[data-ogsb]. The Gmail apps ignore both and invert colors on
 * their own, which turned the white wordmark and button labels brown; the gm-screen/gm-diff
 * blend wrappers (matched only inside Gmail via "u + .body") keep that text white there.
 */
const D = THRML_EMAIL_DARK
const DARK_RULES = `
  .t-body, .t-body > table > tbody > tr > td { background: ${D.bg} !important; background-image: none !important; }
  .t-card, .t-content { background-color: ${D.bg} !important; }
  .t-panel { background-color: ${D.panel} !important; border-color: ${D.border} !important; }
  .t-ink { color: ${D.ink} !important; }
  .t-text { color: ${D.text} !important; }
  .t-muted { color: ${D.muted} !important; }
  .t-kicker, .t-link { color: ${D.accent} !important; }
  .t-hr { border-color: ${D.border} !important; }
  .t-footer { background-color: ${D.bg} !important; }
  .t-art { background-color: #F7F3EE !important; }
  .t-btn { background-color: ${D.ink} !important; color: ${D.bg} !important; }
  .t-btn-label { color: ${D.bg} !important; }
`
export const DARK_MODE_CSS = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {${DARK_RULES}}
  ${DARK_RULES.trim()
    .split("\n")
    .map((rule) => rule.trim())
    .filter(Boolean)
    .map((rule) => `[data-ogsc] ${rule.replace(/, \./g, ", [data-ogsc] .")}`)
    .join("\n  ")}
  u + .body .gm-screen { background: #000; mix-blend-mode: screen; display: inline-block; }
  u + .body .gm-diff { background: #000; mix-blend-mode: difference; display: inline-block; }
`

export type SummaryRow = {
  label: string
  value: string
}

export type CreditHighlight = {
  headline: string
  subline?: string
}

/** Big, bold statement block used by newsletter/marketing sends. */
export type HeroBlock = {
  headline: string
  subline?: string
  cta?: { label: string; href: string }
}

export type ThrmlEmailLayoutProps = {
  preview: string
  /** Small caps label above the headline, e.g. "Booking confirmed" */
  kicker?: string
  title: string
  /** Opening line, e.g. "Hi Alex," */
  greeting?: string
  /** Plain paragraphs (already plain text; rendered as separate blocks) */
  paragraphs?: string[]
  /** Numbered list items (plain text) */
  listItems?: string[]
  summary?: SummaryRow[]
  creditHighlight?: CreditHighlight
  /** Oversized statement block rendered above paragraphs (newsletter style) */
  hero?: HeroBlock
  /** Raw HTML block (listing cards, ticket details, etc.) */
  contentHtml?: string
  children?: React.ReactNode
  cta?: { label: string; href: string }
  /** Muted note below CTA */
  footnote?: string
  /** Extra footer lines (unsubscribe, etc.) */
  footerExtra?: React.ReactNode
  appUrl?: string
  /** Optional onboarding illustration above the content (welcomes, confirmations, milestones). */
  art?: EmailArt
  /** A message quoted in a panel, e.g. a note from the host. Shown after the paragraphs. */
  note?: { label: string; body: string; link?: { label: string; href: string } }
  /** A real photo in the same header frame (e.g. the booked sauna). Takes the place of `art`. */
  photo?: { src: string; alt: string }
}

function resolveAppUrl(appUrl?: string) {
  const base = (appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://usethrml.com").replace(/\/$/, "")
  return base
}

export function ThrmlEmailLayout({
  preview,
  kicker,
  title,
  greeting,
  paragraphs = [],
  listItems = [],
  summary,
  creditHighlight,
  hero,
  contentHtml,
  children,
  cta,
  footnote,
  footerExtra,
  appUrl,
  art,
  photo,
  note,
}: ThrmlEmailLayoutProps) {
  const base = resolveAppUrl(appUrl)
  const notificationsUrl = `${base}/dashboard/account#notifications`

  return (
    <Html>
      <Head>
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style>{DARK_MODE_CSS}</style>
      </Head>
      <Preview>{preview}</Preview>
      <Body className="body t-body" style={styles.body}>
        <Container style={styles.outer}>
          <Section className="t-card" style={styles.card}>
            {/* Wordmark on cream, like the app's onboarding screens */}
            <Section className="t-content" style={styles.header}>
              <Link href={base} style={styles.wordmarkLink}>
                <Text className="t-ink" style={styles.wordmarkText}>
                  thrml
                </Text>
              </Link>
            </Section>

            {photo ? (
              <Section className="t-content" style={styles.artWrap}>
                <Section className="t-art" style={styles.artFrame}>
                  <Img src={photo.src} width="100%" alt={photo.alt} style={styles.photoImg} />
                </Section>
              </Section>
            ) : art ? (
              <Section className="t-content" style={styles.artWrap}>
                <Section className="t-art" style={styles.artFrame}>
                  <Img
                    src={`${base}/email/${ART[art].file}`}
                    width="100%"
                    alt={ART[art].alt}
                    style={styles.artImg}
                  />
                </Section>
              </Section>
            ) : null}

            {/* Main content */}
            <Section className="t-content" style={styles.content}>
              {kicker ? <Text className="t-kicker" style={styles.kicker}>{kicker}</Text> : null}
              <Text className="t-ink" style={styles.title}>{title}</Text>
              {greeting ? <Text className="t-text" style={styles.greeting}>{greeting}</Text> : null}

              {hero ? (
                <Section className="t-panel" style={styles.heroBox}>
                  <Text className="t-ink" style={styles.heroHeadline}>{hero.headline}</Text>
                  {hero.subline ? <Text className="t-text" style={styles.heroSubline}>{hero.subline}</Text> : null}
                  {hero.cta ? (
                    <Section style={styles.heroCtaWrap}>
                      <Button href={hero.cta.href} className="t-btn" style={styles.heroButton}>
                        <span className="t-btn-label">{hero.cta.label}</span>
                      </Button>
                    </Section>
                  ) : null}
                </Section>
              ) : null}

              {creditHighlight ? (
                <Section className="t-panel" style={styles.creditBox}>
                  <Text className="t-ink" style={styles.creditHeadline}>{creditHighlight.headline}</Text>
                  {creditHighlight.subline ? (
                    <Text className="t-text" style={styles.creditSubline}>{creditHighlight.subline}</Text>
                  ) : null}
                </Section>
              ) : null}

              {summary && summary.length > 0 ? (
                <Section className="t-panel" style={styles.summaryBox}>
                  {summary.map((row, i) => (
                    <Section key={`${row.label}-${i}`} style={i < summary.length - 1 ? styles.summaryRow : styles.summaryRowLast}>
                      <Text className="t-muted" style={styles.summaryLabel}>{row.label}</Text>
                      <Text className="t-ink" style={styles.summaryValue}>{row.value}</Text>
                    </Section>
                  ))}
                </Section>
              ) : null}

              {paragraphs.map((p, i) => (
                <Text key={i} className="t-text" style={styles.paragraph}>
                  {p}
                </Text>
              ))}

              {listItems.map((item, i) => (
                <Text key={`list-${i}`} className="t-text" style={styles.listItem}>
                  {i + 1}. {item}
                </Text>
              ))}

              {children}

              {note ? (
                <Section className="t-panel" style={styles.noteBox}>
                  <Text className="t-muted" style={styles.noteLabel}>{note.label}</Text>
                  {note.body.split(/\n+/).filter(Boolean).map((line, i) => (
                    <Text key={i} className="t-ink" style={styles.noteBody}>{line}</Text>
                  ))}
                  {note.link ? (
                    <Link href={note.link.href} style={styles.noteLink}>{note.link.label}</Link>
                  ) : null}
                </Section>
              ) : null}

              {contentHtml ? <div dangerouslySetInnerHTML={{ __html: contentHtml }} /> : null}

              {cta ? (
                <Section style={styles.ctaWrap}>
                  <Button href={cta.href} className="t-btn" style={styles.button}>
                    <span className="t-btn-label">{cta.label}</span>
                  </Button>
                </Section>
              ) : null}

              {footnote ? <Text className="t-muted" style={styles.footnote}>{footnote}</Text> : null}
            </Section>

            <Hr className="t-hr" style={styles.hr} />

            <Section className="t-footer" style={styles.footer}>
              <Text className="t-muted" style={styles.footerText}>
                thrml ·{" "}
                <Link href={base} className="t-link" style={styles.footerLink}>
                  usethrml.com
                </Link>
                {" · "}
                <Link href={`${base}/support`} className="t-link" style={styles.footerLink}>
                  Support
                </Link>
              </Text>
              <Text className="t-muted" style={styles.footerMuted}>
                <Link href={notificationsUrl} className="t-muted" style={styles.footerMutedLink}>
                  Manage notifications
                </Link>
                {" · "}
                <Link href="mailto:hello@usethrml.com" className="t-muted" style={styles.footerMutedLink}>
                  hello@usethrml.com
                </Link>
              </Text>
              {footerExtra}
            </Section>
          </Section>
        </Container>
      </Body>
    </Html>
  )
}

const SERIF = 'Georgia, "Times New Roman", "DM Serif Display", serif'

const styles = {
  body: {
    margin: 0,
    padding: "24px 0",
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
  outer: {
    maxWidth: "560px",
    width: "100%",
    margin: "0 auto",
  },
  card: {
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
    overflow: "hidden" as const,
    border: "none",
  },
  header: {
    padding: "8px 28px 4px",
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
  },
  wordmarkLink: {
    display: "block",
    textDecoration: "none",
  },
  wordmarkText: {
    margin: 0,
    fontFamily: SERIF,
    fontSize: "28px",
    lineHeight: "1.2",
    fontWeight: 400,
    color: THRML_EMAIL_COLORS.ink,
    letterSpacing: "-0.01em",
    textTransform: "lowercase" as const,
  },
  artWrap: {
    padding: "12px 12px 0",
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
  },
  artFrame: {
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
    borderRadius: "20px",
    overflow: "hidden" as const,
  },
  photoImg: {
    display: "block",
    width: "100%",
    height: "auto",
    border: 0,
    borderRadius: "20px",
    backgroundColor: "#E9DED4",
  },
  artImg: {
    display: "block",
    width: "100%",
    height: "auto",
    border: 0,
  },
  content: {
    padding: "24px 28px 8px",
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
  },
  kicker: {
    margin: "0 0 12px",
    fontSize: "12px",
    fontWeight: 500,
    letterSpacing: "0.16em",
    textTransform: "uppercase" as const,
    color: THRML_EMAIL_COLORS.eyebrow,
  },
  title: {
    margin: "0 0 18px",
    fontFamily: SERIF,
    fontSize: "32px",
    lineHeight: "1.1",
    fontWeight: 400,
    color: THRML_EMAIL_COLORS.ink,
    letterSpacing: "-0.01em",
  },
  greeting: {
    margin: "0 0 16px",
    fontSize: "16px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.text,
  },
  heroBox: {
    margin: "4px 0 24px",
    padding: "28px 24px",
    backgroundColor: THRML_EMAIL_COLORS.white,
    border: `1px solid ${THRML_EMAIL_COLORS.line}`,
    borderRadius: "20px",
    textAlign: "left" as const,
  },
  heroHeadline: {
    margin: "0 0 8px",
    fontFamily: SERIF,
    fontSize: "28px",
    lineHeight: "1.15",
    fontWeight: 400,
    color: THRML_EMAIL_COLORS.ink,
  },
  heroSubline: {
    margin: "0 0 4px",
    fontSize: "15px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.text,
  },
  heroCtaWrap: {
    margin: "16px 0 0",
  },
  heroButton: {
    backgroundColor: THRML_EMAIL_COLORS.ink,
    color: THRML_EMAIL_COLORS.warmBg,
    fontSize: "15px",
    fontWeight: 500,
    padding: "14px 28px",
    borderRadius: "999px",
    textDecoration: "none",
  },
  creditBox: {
    margin: "4px 0 22px",
    padding: "20px 22px",
    backgroundColor: THRML_EMAIL_COLORS.white,
    border: `1px solid ${THRML_EMAIL_COLORS.line}`,
    borderRadius: "16px",
  },
  creditHeadline: {
    margin: "0 0 6px",
    fontFamily: SERIF,
    fontSize: "30px",
    lineHeight: "1.15",
    color: THRML_EMAIL_COLORS.orange,
  },
  creditSubline: {
    margin: 0,
    fontSize: "14px",
    lineHeight: "1.55",
    color: THRML_EMAIL_COLORS.text,
  },
  noteBox: {
    margin: "4px 0 22px",
    padding: "16px 20px",
    backgroundColor: THRML_EMAIL_COLORS.white,
    borderRadius: "16px",
    border: `1px solid ${THRML_EMAIL_COLORS.line}`,
    borderLeft: `3px solid ${THRML_EMAIL_COLORS.orange}`,
  },
  noteLabel: {
    margin: "0 0 6px",
    fontSize: "12px",
    lineHeight: "1.4",
    letterSpacing: "0.04em",
    textTransform: "uppercase" as const,
    color: THRML_EMAIL_COLORS.muted,
  },
  noteBody: {
    margin: "0 0 8px",
    fontSize: "15px",
    lineHeight: "1.55",
    color: THRML_EMAIL_COLORS.ink,
  },
  noteLink: {
    fontSize: "14px",
    fontWeight: 600,
    color: THRML_EMAIL_COLORS.eyebrow,
    textDecoration: "underline",
  },
  summaryBox: {
    margin: "4px 0 22px",
    padding: "18px 20px",
    backgroundColor: THRML_EMAIL_COLORS.white,
    borderRadius: "16px",
    border: `1px solid ${THRML_EMAIL_COLORS.line}`,
  },
  listItem: {
    margin: "0 0 10px",
    paddingLeft: "2px",
    fontSize: "16px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.text,
  },
  summaryRow: {
    marginBottom: "14px",
  },
  summaryRowLast: {
    marginBottom: 0,
  },
  summaryLabel: {
    margin: "0 0 4px",
    fontSize: "11px",
    fontWeight: 500,
    letterSpacing: "0.14em",
    textTransform: "uppercase" as const,
    color: THRML_EMAIL_COLORS.muted,
  },
  summaryValue: {
    margin: 0,
    fontSize: "16px",
    lineHeight: "1.5",
    color: THRML_EMAIL_COLORS.ink,
    fontWeight: 500,
  },
  paragraph: {
    margin: "0 0 14px",
    fontSize: "16px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.text,
  },
  ctaWrap: {
    margin: "14px 0 6px",
  },
  button: {
    backgroundColor: THRML_EMAIL_COLORS.ink,
    color: THRML_EMAIL_COLORS.warmBg,
    fontSize: "15px",
    fontWeight: 500,
    padding: "16px 32px",
    borderRadius: "999px",
    textDecoration: "none",
  },
  footnote: {
    margin: "18px 0 0",
    fontSize: "13px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.muted,
  },
  hr: {
    borderColor: THRML_EMAIL_COLORS.line,
    borderWidth: "1px 0 0",
    margin: "20px 28px 0",
    width: "auto",
  },
  footer: {
    padding: "16px 28px 24px",
    backgroundColor: THRML_EMAIL_COLORS.warmBg,
  },
  footerText: {
    margin: "0 0 6px",
    fontSize: "12px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.muted,
  },
  footerLink: {
    color: THRML_EMAIL_COLORS.muted,
    textDecoration: "underline",
  },
  footerMuted: {
    margin: 0,
    fontSize: "12px",
    lineHeight: "1.6",
    color: THRML_EMAIL_COLORS.muted,
  },
  footerMutedLink: {
    color: THRML_EMAIL_COLORS.muted,
    textDecoration: "underline",
  },
} as const

export default ThrmlEmailLayout
