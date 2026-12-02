/**
 * Single source of truth for published legal document versions.
 * When terms, privacy, or host agreement pages change materially, bump the matching value
 * and deploy so clients / profile writes stay aligned with on-site policy text.
 */
export const LEGAL_VERSIONS = {
  // Must match the active rows in legal_documents (the published text).
  TERMS: "v1.4",
  PRIVACY: "v1.4",
  HOST_AGREEMENT: "host-v2.0-2026-12",
} as const
