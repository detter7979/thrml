/**
 * Shrinks a photo in the browser before upload: longest side to maxDimension, re-encoded as
 * JPEG. Phone photos (3-8 MB) come out around 200-500 KB, which keeps uploads under Vercel's
 * 4.5 MB request limit. PDFs, small files and anything the browser can't decode (HEIC
 * outside Safari) pass through unchanged.
 */
export async function compressImageForUpload(
  file: File,
  { maxDimension = 1600, quality = 0.82, skipBelowBytes = 400 * 1024 } = {}
): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= skipBelowBytes) return file
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
    if (!blob || blob.size >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg"
    return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() })
  } catch {
    return file
  }
}
