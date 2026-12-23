import { NextResponse } from "next/server"

import { reopenAccount } from "@/lib/account/closure"
import { logAdminAction } from "@/lib/admin-audit"
import { requireAdminApi } from "@/lib/admin-guard"
import { sendAccountReopenedEmail } from "@/lib/emails/account-deletion"

/** Reopen an account its owner closed, during the 30 days before it's erased. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { error, admin, user } = await requireAdminApi()
  if (error || !admin || !user) return error

  try {
    const result = await reopenAccount(admin, id)
    if (!result.reopened) {
      return NextResponse.json(
        { error: "This account isn't closing, or it has already been erased." },
        { status: 409 }
      )
    }

    const { data: authUser } = await admin.auth.admin.getUserById(id)
    const email = authUser.user?.email ?? null
    let emailed = false
    if (email) {
      const sent = await sendAccountReopenedEmail({
        userId: id,
        email,
        firstName: result.fullName?.split(/\s+/)[0] ?? null,
        listingsRestored: result.listingsRestored,
      }).catch(() => ({ sent: false }))
      emailed = Boolean(sent.sent)
    }

    await logAdminAction(admin, {
      adminId: user.id,
      action: "account_restore",
      targetType: "user",
      targetId: id,
      details: { listings_restored: result.listingsRestored, user_notified: emailed },
    })

    return NextResponse.json({ success: true, listingsRestored: result.listingsRestored, userNotified: emailed })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Unable to restore account." }, { status: 500 })
  }
}
