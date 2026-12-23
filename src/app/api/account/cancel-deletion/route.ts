import { NextResponse } from "next/server"

import { reopenAccount } from "@/lib/account/closure"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export async function POST() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const result = await reopenAccount(createAdminClient(), user.id)
    return NextResponse.json({ success: true, listingsRestored: result.listingsRestored })
  } catch (error) {
    console.error("[account/reopen] failed", user.id, error)
    return NextResponse.json({ error: "We couldn't reopen your account. Please try again." }, { status: 500 })
  }
}
