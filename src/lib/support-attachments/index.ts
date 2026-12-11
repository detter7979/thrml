import type { createAdminClient } from "@/lib/supabase/admin"

type AdminClient = ReturnType<typeof createAdminClient>

export const SUPPORT_ATTACHMENTS_BUCKET = "support-attachments"
export const SUPPORT_MAX_FILES = 4
/** Vercel caps a request body at 4.5 MB, so the form shrinks photos and keeps the total under this. */
export const SUPPORT_MAX_TOTAL_BYTES = 4 * 1024 * 1024
export const SUPPORT_MAX_FILE_BYTES = 4 * 1024 * 1024
export const SUPPORT_ATTACHMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
] as const

export type SupportAttachment = { path: string; name: string; type: string; size: number }

export function validateSupportFiles(files: File[]): string | null {
  if (files.length > SUPPORT_MAX_FILES) return `Attach up to ${SUPPORT_MAX_FILES} files.`
  let total = 0
  for (const file of files) {
    if (!(SUPPORT_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
      return "Files must be photos (JPG, PNG, WebP, HEIC) or PDFs."
    }
    if (file.size > SUPPORT_MAX_FILE_BYTES) return "Each file must be under 4 MB."
    total += file.size
  }
  if (total > SUPPORT_MAX_TOTAL_BYTES) return "Attachments must add up to less than 4 MB."
  return null
}

function safeFileName(name: string) {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").slice(-80)
  return cleaned || "file"
}

/** Uploads files under <ticketId>/ and returns the ones that saved. */
export async function uploadSupportFiles(
  admin: AdminClient,
  ticketId: string,
  files: File[]
): Promise<SupportAttachment[]> {
  const saved: SupportAttachment[] = []
  for (const [index, file] of files.entries()) {
    const path = `${ticketId}/${Date.now()}-${index}-${safeFileName(file.name)}`
    const { error } = await admin.storage
      .from(SUPPORT_ATTACHMENTS_BUCKET)
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
    if (error) {
      console.error("[support-attachments] upload failed", { ticketId, message: error.message })
      continue
    }
    saved.push({ path, name: file.name.slice(0, 120) || "file", type: file.type, size: file.size })
  }
  return saved
}

export function parseAttachments(value: unknown): SupportAttachment[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is SupportAttachment =>
      Boolean(item) && typeof item === "object" && typeof (item as SupportAttachment).path === "string"
  )
}

/** Short-lived links for viewing private attachments. */
export async function signSupportAttachments(
  admin: AdminClient,
  attachments: SupportAttachment[],
  expiresInSeconds = 60 * 60
): Promise<Array<SupportAttachment & { url: string | null }>> {
  if (attachments.length === 0) return []
  const { data } = await admin.storage
    .from(SUPPORT_ATTACHMENTS_BUCKET)
    .createSignedUrls(
      attachments.map((a) => a.path),
      expiresInSeconds
    )
  return attachments.map((a, i) => ({ ...a, url: data?.[i]?.signedUrl ?? null }))
}
