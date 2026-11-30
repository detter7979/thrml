"use client"

import { useCallback, useEffect, useState } from "react"
import { usePathname } from "next/navigation"

import { createClient } from "@/lib/supabase/client"

export type ViewerRole = "loading" | "anon" | "guest" | "host"

/** Fire after anything that can turn someone into a host (applying, accepting, listing). */
export const HOST_STATUS_CHANGED_EVENT = "thrml:host-status-changed"

export function notifyHostStatusChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(HOST_STATUS_CHANGED_EVENT))
}

/**
 * Whether the signed-in person is a host. Re-checked on every page change and when
 * HOST_STATUS_CHANGED_EVENT fires, so the menu and home page update right after someone becomes
 * a host instead of only after a full reload.
 */
export type Viewer = {
  role: ViewerRole
  /** Hosts only: agreement, a live listing, ID and payouts (or payouts in Stripe review) are all done. */
  hostSetupDone: boolean
}

export function useViewerRole(): ViewerRole {
  return useViewer().role
}

export function useViewer(): Viewer {
  const pathname = usePathname()
  const [viewer, setViewer] = useState<Viewer>({ role: "loading", hostSetupDone: false })

  const load = useCallback(async () => {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setViewer({ role: "anon", hostSetupDone: false })
      return
    }
    const [{ data: profileRow }, { data: listingRows }] = await Promise.all([
      supabase
        .from("profiles")
        .select("ui_intent, is_host, host_terms_accepted, id_verified, stripe_payouts_enabled, stripe_onboarding_complete")
        .eq("id", user.id)
        .maybeSingle(),
      supabase.from("listings").select("is_active").eq("host_id", user.id).eq("is_deleted", false),
    ])
    const profile = profileRow as {
      ui_intent?: string | null
      is_host?: boolean | null
      host_terms_accepted?: boolean | null
      id_verified?: boolean | null
      stripe_payouts_enabled?: boolean | null
      stripe_onboarding_complete?: boolean | null
    } | null
    const listings = (listingRows ?? []) as Array<{ is_active?: boolean | null }>
    const intent = profile?.ui_intent ?? null
    const isHost = intent === "host" || intent === "both" || profile?.is_host === true || listings.length > 0
    const hostSetupDone =
      isHost &&
      listings.some((l) => l.is_active === true) &&
      profile?.id_verified === true &&
      (profile?.stripe_payouts_enabled === true || profile?.stripe_onboarding_complete === true)
    setViewer({ role: isHost ? "host" : "guest", hostSetupDone })
  }, [])

  useEffect(() => {
    // Deferred a tick so the effect itself doesn't set state synchronously.
    void Promise.resolve().then(load)
  }, [load, pathname])

  useEffect(() => {
    const refresh = () => void load()
    window.addEventListener(HOST_STATUS_CHANGED_EVENT, refresh)
    window.addEventListener("focus", refresh)
    return () => {
      window.removeEventListener(HOST_STATUS_CHANGED_EVENT, refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [load])

  return viewer
}
