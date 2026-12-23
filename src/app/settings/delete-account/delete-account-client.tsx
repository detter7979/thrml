"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"

type DeleteAccountClientProps = {
  deletionRequestedAt: string | null
  userEmail: string
  upcomingBookings: number
  hasLiveListings: boolean
}

export function DeleteAccountClient({
  deletionRequestedAt,
  userEmail,
  upcomingBookings,
  hasLiveListings,
}: DeleteAccountClientProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const graceEndsAt = deletionRequestedAt
    ? new Date(new Date(deletionRequestedAt).getTime() + 30 * 24 * 60 * 60 * 1000)
    : null

  async function handleRequestDeletion() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/account/delete-request", { method: "POST" })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? "Request failed")
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  async function handleCancelDeletion() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/account/cancel-deletion", { method: "POST" })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? "Cancel failed")
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-12 md:px-8">
      <h1 className="font-serif text-3xl text-[#1A1410]">
        {graceEndsAt ? "Your account is closing" : "Close your account"}
      </h1>
      <p className="mt-2 text-sm text-[#5F5148]">Signed in as {userEmail}</p>

      {graceEndsAt ? (
        <div className="mt-8 space-y-4 rounded-2xl border border-[#E8DDD6] bg-white p-6">
          <p className="text-sm leading-relaxed text-[#2F241E]">
            It closes on{" "}
            <strong>
              {graceEndsAt.toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
                timeZone: "America/Los_Angeles",
              })}
            </strong>
            . Until then you can reopen it, and any listings that went offline come back. After that, your personal
            details are erased and it can&apos;t be undone.
          </p>
          <Button
            type="button"
            className="rounded-full bg-[#C4623A] text-white hover:bg-[#b05530]"
            disabled={loading}
            onClick={() => void handleCancelDeletion()}
          >
            {loading ? "Reopening..." : "Keep my account"}
          </Button>
        </div>
      ) : (
        <div className="mt-8 space-y-4 rounded-2xl border border-[#E8DDD6] bg-white p-6">
          <p className="text-sm leading-relaxed text-[#2F241E]">
            You have <strong>30 days</strong> to change your mind. Sign in during that time and you can reopen your
            account.
          </p>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#5F5148]">
            {hasLiveListings ? <li>Your listings go offline now.</li> : null}
            {upcomingBookings > 0 ? (
              <li>
                You have {upcomingBookings} upcoming booking{upcomingBookings === 1 ? "" : "s"}. Closing your account
                doesn&apos;t cancel {upcomingBookings === 1 ? "it" : "them"}.
              </li>
            ) : null}
            <li>After 30 days we delete your name, email, phone and photo. That can&apos;t be undone.</li>
            <li>We keep booking and payment records for up to 7 years where the law requires it.</li>
          </ul>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={loading}
            onClick={() => void handleRequestDeletion()}
          >
            {loading ? "Closing..." : "Close my account"}
          </Button>
        </div>
      )}

      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}

      <p className="mt-8 text-sm text-[#5F5148]">
        <Link href="/dashboard/account" className="text-[#C4623A] underline hover:text-[#b05530]">
          Back to Profile
        </Link>
      </p>
    </div>
  )
}
