import type { Metadata } from "next"

import { countUpcomingBookings } from "@/lib/account/closure"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

import { DeleteAccountClient } from "./delete-account-client"

export const metadata: Metadata = {
  title: "Close account",
  robots: { index: false, follow: false },
}

export default async function DeleteAccountPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: profile } = await supabase
    .from("profiles")
    .select("deletion_requested_at")
    .eq("id", user!.id)
    .maybeSingle()

  const admin = createAdminClient()
  const [upcomingBookings, { count: liveListings }] = await Promise.all([
    countUpcomingBookings(admin, user!.id),
    admin.from("listings").select("id", { count: "exact", head: true }).eq("host_id", user!.id).eq("is_active", true),
  ])

  return (
    <DeleteAccountClient
      upcomingBookings={upcomingBookings}
      hasLiveListings={(liveListings ?? 0) > 0}
      deletionRequestedAt={
        typeof profile?.deletion_requested_at === "string" ? profile.deletion_requested_at : null
      }
      userEmail={user!.email ?? ""}
    />
  )
}
