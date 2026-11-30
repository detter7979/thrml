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
export function useViewerRole(): ViewerRole {
  const pathname = usePathname()
  const [role, setRole] = useState<ViewerRole>("loading")

  const load = useCallback(async () => {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setRole("anon")
      return
    }
    const [{ data: profile }, { count }] = await Promise.all([
      supabase.from("profiles").select("ui_intent, is_host").eq("id", user.id).maybeSingle(),
      supabase.from("listings").select("id", { count: "exact", head: true }).eq("host_id", user.id).eq("is_deleted", false),
    ])
    const intent = (profile as { ui_intent?: string | null } | null)?.ui_intent ?? null
    const isHost =
      intent === "host" ||
      intent === "both" ||
      (profile as { is_host?: boolean | null } | null)?.is_host === true ||
      (count ?? 0) > 0
    setRole(isHost ? "host" : "guest")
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

  return role
}
