"use client"

import { useCallback, useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, ExternalLink, FileText, X } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

export type MediaItem = { url: string | null; name?: string; type?: string }

function isImage(item: MediaItem) {
  if (item.type) return item.type.startsWith("image/")
  return !/\.pdf($|\?)/i.test(item.url ?? "")
}

/**
 * Evidence thumbnails that open in a full-screen viewer: arrows or ← → to move between
 * files, Esc to close. PDFs show as a card with a link, because the site's security policy
 * doesn't allow embedding storage files in a frame.
 */
export function MediaViewer({ items, label = "Evidence" }: { items: MediaItem[]; label?: string }) {
  const usable = items.filter((item): item is MediaItem & { url: string } => Boolean(item.url))
  const [index, setIndex] = useState<number | null>(null)
  const count = usable.length

  const step = useCallback(
    (delta: number) => setIndex((current) => (current === null ? current : (current + delta + count) % count)),
    [count]
  )

  useEffect(() => {
    if (index === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") step(1)
      if (event.key === "ArrowLeft") step(-1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [index, step])

  if (count === 0) return null
  const current = index === null ? null : usable[index]

  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {usable.map((item, i) => (
          <li key={item.url}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              title={item.name ?? `${label} ${i + 1}`}
              className="group relative block size-20 overflow-hidden rounded-lg border border-[#DCCDBA] bg-[#F3EADD] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9A4A33]"
            >
              {isImage(item) ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
                <img src={item.url} alt={item.name ?? `${label} ${i + 1}`} className="size-full object-cover transition-transform group-hover:scale-105" />
              ) : (
                <span className="flex size-full flex-col items-center justify-center gap-1 px-1 text-[10px] text-[#6E5B49]">
                  <FileText className="size-6" />
                  <span className="line-clamp-2 break-all text-center">{item.name ?? "PDF"}</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      <Dialog open={index !== null} onOpenChange={(open) => (!open ? setIndex(null) : undefined)}>
        <DialogContent
          showCloseButton={false}
          className="max-w-[min(96vw,1100px)] gap-0 border-none bg-[#1A1410] p-0 text-white sm:max-w-[min(96vw,1100px)]"
        >
          <DialogTitle className="sr-only">{current?.name ?? label}</DialogTitle>
          <DialogDescription className="sr-only">
            {label} {index !== null ? index + 1 : 0} of {count}
          </DialogDescription>
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <p className="min-w-0 truncate text-white/80">
              {current?.name ?? label} <span className="text-white/50">· {index !== null ? index + 1 : 0} of {count}</span>
            </p>
            <div className="flex shrink-0 items-center gap-1">
              {current ? (
                <a
                  href={current.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-white/80 hover:bg-white/10"
                >
                  <ExternalLink className="size-3.5" /> Open original
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setIndex(null)}
                aria-label="Close"
                className="rounded-md p-1.5 text-white/80 hover:bg-white/10"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
          <div className="relative flex h-[min(78vh,760px)] items-center justify-center bg-black/40">
            {current && isImage(current) ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
              <img src={current.url} alt={current.name ?? label} className="max-h-full max-w-full object-contain" />
            ) : current ? (
              <a
                href={current.url}
                target="_blank"
                rel="noreferrer"
                className="flex flex-col items-center gap-3 rounded-xl border border-white/20 px-10 py-8 text-white/90 hover:bg-white/5"
              >
                <FileText className="size-12" />
                <span className="max-w-xs break-all text-center text-sm">{current.name ?? "Document"}</span>
                <span className="text-xs text-white/60">Open the PDF in a new tab</span>
              </a>
            ) : null}
            {count > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label="Previous"
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label="Next"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 hover:bg-white/20"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            ) : null}
          </div>
          {count > 1 ? (
            <div className="flex justify-center gap-2 overflow-x-auto px-4 py-3">
              {usable.map((item, i) => (
                <button
                  key={item.url}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Show ${item.name ?? `${label} ${i + 1}`}`}
                  className={`size-12 shrink-0 overflow-hidden rounded-md border ${i === index ? "border-white" : "border-white/20 opacity-60 hover:opacity-100"}`}
                >
                  {isImage(item) ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
                    <img src={item.url} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center">
                      <FileText className="size-5" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
