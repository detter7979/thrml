"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

type Tone = "default" | "danger"

type ConfirmOptions = {
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: Tone
}

type PromptOptions = ConfirmOptions & {
  label?: string
  placeholder?: string
  defaultValue?: string
  /** Minimum length once trimmed. 0 means the field is optional. */
  minLength?: number
  multiline?: boolean
}

type NotifyOptions = { title: string; message?: ReactNode; okLabel?: string }

type Request =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void }
  | { kind: "notify"; options: NotifyOptions; resolve: () => void }

type AdminDialogApi = {
  /** Resolves true when confirmed, false when cancelled. Replaces window.confirm. */
  confirm: (options: ConfirmOptions) => Promise<boolean>
  /** Resolves the trimmed text, or null when cancelled. Replaces window.prompt. */
  prompt: (options: PromptOptions) => Promise<string | null>
  /** A message with one button. Replaces window.alert. */
  notify: (options: NotifyOptions) => Promise<void>
}

const AdminDialogContext = createContext<AdminDialogApi | null>(null)

export function useAdminDialog(): AdminDialogApi {
  const api = useContext(AdminDialogContext)
  if (!api) throw new Error("useAdminDialog must be used inside <AdminDialogProvider>")
  return api
}

const buttonBase =
  "inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
const cancelClass = `${buttonBase} border border-[#DCCDBA] bg-white text-[#2A2118] hover:bg-[#F7F1E8]`
const confirmClass: Record<Tone, string> = {
  default: `${buttonBase} bg-[#2A2118] text-white hover:bg-[#3E3126]`,
  danger: `${buttonBase} bg-[#B3261E] text-white hover:bg-[#9A1F18]`,
}

/** Site-styled confirm / prompt / notice dialogs for the admin area. One open at a time. */
export function AdminDialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null)
  const [value, setValue] = useState("")
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)

  const open = useCallback((next: Request) => {
    setValue(next.kind === "prompt" ? (next.options.defaultValue ?? "") : "")
    setRequest(next)
  }, [])

  const api: AdminDialogApi = {
    confirm: (options) => new Promise((resolve) => open({ kind: "confirm", options, resolve })),
    prompt: (options) => new Promise((resolve) => open({ kind: "prompt", options, resolve })),
    notify: (options) => new Promise((resolve) => open({ kind: "notify", options, resolve })),
  }

  useEffect(() => {
    if (request?.kind === "prompt") {
      const t = setTimeout(() => inputRef.current?.focus(), 30)
      return () => clearTimeout(t)
    }
  }, [request])

  function close(confirmed: boolean) {
    if (!request) return
    if (request.kind === "confirm") request.resolve(confirmed)
    else if (request.kind === "prompt") request.resolve(confirmed ? value.trim() : null)
    else request.resolve()
    setRequest(null)
  }

  const options = request?.options
  const tone: Tone = request && request.kind !== "notify" ? (request.options.tone ?? "default") : "default"
  const minLength = request?.kind === "prompt" ? (request.options.minLength ?? 0) : 0
  const tooShort = request?.kind === "prompt" && value.trim().length < minLength

  return (
    <AdminDialogContext.Provider value={api}>
      {children}
      <Dialog open={Boolean(request)} onOpenChange={(isOpen) => (!isOpen ? close(false) : undefined)}>
        <DialogContent className="border-[#DCCDBA] bg-[#FCF8F3] text-[#2A2118] sm:max-w-md">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!tooShort) close(true)
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle className="font-serif text-xl font-normal text-[#2A2118]">{options?.title}</DialogTitle>
              {options?.message ? (
                <DialogDescription asChild>
                  <div className="whitespace-pre-line text-sm leading-relaxed text-[#6E5B49]">{options.message}</div>
                </DialogDescription>
              ) : (
                <DialogDescription className="sr-only">{options?.title}</DialogDescription>
              )}
            </DialogHeader>

            {request?.kind === "prompt" ? (
              <label className="block text-sm text-[#2A2118]">
                {request.options.label ? <span className="mb-1 block font-medium">{request.options.label}</span> : null}
                {request.options.multiline === false ? (
                  <input
                    ref={inputRef}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={request.options.placeholder}
                    className="h-10 w-full rounded-lg border border-[#DCCDBA] bg-white px-3 text-sm outline-none focus:border-[#9A4A33]"
                  />
                ) : (
                  <textarea
                    ref={inputRef}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={request.options.placeholder}
                    rows={3}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !tooShort) close(true)
                    }}
                    className="w-full rounded-lg border border-[#DCCDBA] bg-white px-3 py-2 text-sm outline-none focus:border-[#9A4A33]"
                  />
                )}
                {minLength > 0 ? (
                  <span className={`mt-1 block text-xs ${tooShort && value ? "text-[#B3261E]" : "text-[#7A6A5D]"}`}>
                    At least {minLength} characters.
                  </span>
                ) : (
                  <span className="mt-1 block text-xs text-[#7A6A5D]">Optional.</span>
                )}
              </label>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-2">
              {request?.kind !== "notify" ? (
                <button type="button" className={cancelClass} onClick={() => close(false)}>
                  {(options as ConfirmOptions | undefined)?.cancelLabel ?? "Cancel"}
                </button>
              ) : null}
              <button type="submit" className={confirmClass[tone]} disabled={tooShort}>
                {request?.kind === "notify"
                  ? ((options as NotifyOptions | undefined)?.okLabel ?? "OK")
                  : ((options as ConfirmOptions | undefined)?.confirmLabel ?? "Confirm")}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AdminDialogContext.Provider>
  )
}
