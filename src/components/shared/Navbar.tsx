"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { trackMetaEvent } from "@/components/meta-pixel"
import { AppTabBar } from "@/components/shared/AppTabBar"
import { trackBecomeHostClick } from "@/lib/tracking/google-ads"
import { createClient } from "@/lib/supabase/client"
import { useViewerRole } from "@/hooks/useViewerRole"
import { unregisterPushDevice } from "@/lib/native/capacitor"

const PROFILE_NAME_OVERRIDE_KEY = "thrml.profileNameOverride"

export function Navbar() {
  const pathname = usePathname()
  const pathForAuth = pathname || "/"
  const loginHref = `/login?next=${encodeURIComponent(pathForAuth)}`
  const signupHref = `/signup?next=${encodeURIComponent(pathForAuth)}`
  const isHome = pathname === "/"
  const [scrolled, setScrolled] = useState(() => !isHome)
  const [userName, setUserName] = useState<string | null>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [loggedIn, setLoggedIn] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  // Re-checked on navigation and when someone becomes a host, not just once on mount.
  const viewerRole = useViewerRole()
  const isHost = viewerRole === "host"
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false)

  function normalizeAvatarUrl(value: unknown) {
    return typeof value === "string" && value.trim().length > 0 ? value : null
  }

  function normalizeName(value: unknown) {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
  }

  function getProfileNameOverride() {
    try {
      return normalizeName(localStorage.getItem(PROFILE_NAME_OVERRIDE_KEY))
    } catch {
      return null
    }
  }

  useEffect(() => {
    if (!isHome) return

    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [isHome])

  useEffect(() => {
    const load = async () => {
      const profileNameOverride = getProfileNameOverride()
      if (profileNameOverride) {
        setUserName(profileNameOverride)
      }
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        setLoggedIn(false)
        return
      }
      setLoggedIn(true)
      const fallbackName = normalizeName(user.user_metadata.full_name) ?? user.email ?? "Member"
      const profileSelectPrimary = "full_name, avatar_url, ui_intent, is_host, host_status"
      const profileSelectFallback = "full_name, avatar_url, ui_intent"
      const loadProfileById = async () => {
        const primary = await supabase
          .from("profiles")
          .select(profileSelectPrimary)
          .eq("id", user.id)
          .maybeSingle()
        if (
          !primary.error ||
          !primary.error.message?.includes("column profiles.is_host does not exist")
        ) {
          return primary
        }
        return supabase
          .from("profiles")
          .select(profileSelectFallback)
          .eq("id", user.id)
          .maybeSingle()
      }
      const loadProfileByUserId = async () => {
        const primary = await supabase
          .from("profiles")
          .select(profileSelectPrimary)
          .eq("user_id", user.id)
          .maybeSingle()
        if (
          !primary.error ||
          !(
            primary.error.message?.includes("column profiles.user_id does not exist") ||
            primary.error.message?.includes("column profiles.is_host does not exist")
          )
        ) {
          return primary
        }
        if (primary.error.message?.includes("column profiles.user_id does not exist")) {
          return { data: null, error: primary.error }
        }
        return supabase
          .from("profiles")
          .select(profileSelectFallback)
          .eq("user_id", user.id)
          .maybeSingle()
      }
      const [{ data: profileById }, { data: profileByUserId, error: profileByUserIdError }] =
        await Promise.all([loadProfileById(), loadProfileByUserId()])
      const isMissingUserIdColumn = Boolean(profileByUserIdError?.message?.includes("column profiles.user_id does not exist"))
      const legacyProfile = isMissingUserIdColumn ? null : profileByUserId
      const profile = profileById
        ? {
            ...legacyProfile,
            ...profileById,
            full_name: normalizeName(profileById.full_name) ?? normalizeName(legacyProfile?.full_name),
            avatar_url: normalizeAvatarUrl(profileById.avatar_url) ?? normalizeAvatarUrl(legacyProfile?.avatar_url),
            ui_intent: profileById.ui_intent ?? legacyProfile?.ui_intent ?? null,
            is_host:
              typeof (profileById as Record<string, unknown>).is_host === "boolean"
                ? ((profileById as Record<string, unknown>).is_host as boolean)
                : typeof (legacyProfile as Record<string, unknown> | null)?.is_host === "boolean"
                  ? ((legacyProfile as Record<string, unknown>).is_host as boolean)
                  : null,
            host_status:
              typeof (profileById as Record<string, unknown>).host_status === "string"
                ? ((profileById as Record<string, unknown>).host_status as string)
                : typeof (legacyProfile as Record<string, unknown> | null)?.host_status === "string"
                  ? ((legacyProfile as Record<string, unknown>).host_status as string)
                  : null,
          }
        : legacyProfile
      setUserName(profileNameOverride ?? profile?.full_name ?? fallbackName)
      setAvatarUrl(normalizeAvatarUrl(profile?.avatar_url))
      const refreshUnread = async () => {
        const res = await fetch("/api/conversations")
        if (!res.ok) return
        const payload = (await res.json()) as { conversations?: Array<{ unread_count?: number }> }
        const next = (payload.conversations ?? []).reduce((sum, item) => sum + Number(item.unread_count ?? 0), 0)
        setUnreadCount(next)
      }
      await refreshUnread()

      const messagesChannel = supabase
        .channel(`navbar-messages-${user.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
          void refreshUnread()
        })
        .subscribe()

      const conversationsChannel = supabase
        .channel(`navbar-conversations-${user.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
          void refreshUnread()
        })
        .subscribe()

      return () => {
        supabase.removeChannel(messagesChannel)
        supabase.removeChannel(conversationsChannel)
      }
    }
    let cleanup: (() => void) | undefined
    void load().then((maybeCleanup) => {
      cleanup = maybeCleanup
    })
    return () => cleanup?.()
  }, [])

  useEffect(() => {
    const handleProfileUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{ fullName?: unknown; avatarUrl?: unknown }>
      const nextFullName = customEvent.detail?.fullName
      const nextAvatarUrl = customEvent.detail?.avatarUrl
      if (typeof nextFullName === "string" && nextFullName.trim().length > 0) {
        const normalizedFullName = nextFullName.trim()
        try {
          localStorage.setItem(PROFILE_NAME_OVERRIDE_KEY, normalizedFullName)
        } catch {
          // Ignore storage failures and continue event syncing.
        }
        setUserName(normalizedFullName)
      }
      if (typeof nextAvatarUrl === "string" && nextAvatarUrl.trim().length > 0) {
        setAvatarUrl(nextAvatarUrl.trim())
      }
    }

    window.addEventListener("app:profile-updated", handleProfileUpdate)
    return () => window.removeEventListener("app:profile-updated", handleProfileUpdate)
  }, [])

  async function handleSignOut() {
    await unregisterPushDevice()
    const supabase = createClient()
    await supabase.auth.signOut()
    try {
      localStorage.removeItem(PROFILE_NAME_OVERRIDE_KEY)
    } catch {
      // Ignore storage failures during sign out.
    }
    setLoggedIn(false)
    setUserName(null)
    setAvatarUrl(null)
    window.location.assign("/")
  }

  function closeUserMenu() {
    setIsUserMenuOpen(false)
  }

  const homeTransparent = isHome && !scrolled
  const desktopLinkColor = homeTransparent ? "text-[#F5EFE8]" : "text-[#1A1410]"
  const initials = (userName ?? "M")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  return (
    <>
    <header
      className={`top-0 z-50 w-full ${isHome ? "fixed" : "sticky"} ${
        homeTransparent
          ? "bg-transparent"
          : "bg-white/96 shadow-[0_8px_24px_rgba(26,20,16,0.08)] backdrop-blur"
      }`}
      style={{
        transition:
          "background-color 0.4s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.4s cubic-bezier(0.22, 1, 0.36, 1), backdrop-filter 0.4s ease",
      }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 md:px-8">
        <Link href="/" className={`font-serif text-3xl lowercase tracking-tight ${desktopLinkColor}`}>
          thrml
        </Link>

        {!loggedIn ? (
          <div className="flex items-center gap-3 md:hidden">
            <Link href={loginHref} className={`text-sm ${desktopLinkColor}`}>
              Log in
            </Link>
            <Link href={signupHref} className="rounded-full bg-[#C75B3A] px-4 py-2 text-sm font-medium text-white">
              Sign up
            </Link>
          </div>
        ) : null}

        <nav className="hidden items-center gap-7 md:flex">
          {/* One dashboard link for everyone signed in. Guests already see "Become a host" in the
              account menu and on the home page, so a third copy here read as pushy. */}
          {loggedIn && viewerRole !== "loading" ? (
            <Link href="/dashboard" className={`text-sm font-medium ${desktopLinkColor}`}>
              My dashboard
            </Link>
          ) : null}
          {loggedIn ? (
            <DropdownMenu open={isUserMenuOpen} onOpenChange={setIsUserMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex items-center gap-2 rounded-full border border-current/20 px-2 py-1"
                  aria-label={`Account menu for ${userName ?? "Member"}`}
                >
                  <Avatar size="sm">
                    <AvatarImage src={avatarUrl ?? undefined} alt={userName ?? "Member"} />
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                  <span className={`text-sm ${desktopLinkColor}`}>{userName?.split(" ")[0] ?? "Account"}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>{userName ?? "Member"}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/dashboard" onClick={closeUserMenu}>
                    My dashboard
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard/bookings" onClick={closeUserMenu}>
                    Bookings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard/saved" onClick={closeUserMenu}>
                    Saved spaces
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    href="/dashboard/messages"
                    className="flex items-center justify-between gap-2"
                    onClick={closeUserMenu}
                  >
                    Messages
                    {unreadCount > 0 ? (
                      unreadCount > 9 ? (
                        <span className="rounded-full bg-[#C93C3C] px-1.5 py-0.5 text-[10px] text-white">9+</span>
                      ) : (
                        <span className="size-2 rounded-full bg-[#C93C3C]" />
                      )
                    ) : null}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard/support" onClick={closeUserMenu}>
                    Help requests
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard/account" onClick={closeUserMenu}>
                    Account
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {isHost ? (
                  <>
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard/listings" onClick={closeUserMenu}>
                        My listings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard/earnings" onClick={closeUserMenu}>
                        Earnings
                      </Link>
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem asChild className="text-[#8B4513] font-medium">
                    <Link
                      href="/become-a-host"
                      onClick={() => {
                        trackBecomeHostClick("/become-a-host")
                        trackMetaEvent(
                          "become_host_click",
                          {
                            content_name: "become_a_host",
                            source: "nav",
                          },
                          { custom: true }
                        )
                        closeUserMenu()
                      }}
                    >
                      Become a host
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    closeUserMenu()
                    await handleSignOut()
                  }}
                >
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              {!isHome ? (
                <Button
                  asChild
                  variant="ghost"
                  className={`rounded-full border border-current/25 px-5 hover:bg-white/10 ${desktopLinkColor}`}
                >
                  <Link
                    href="/become-a-host"
                    onClick={() => {
                      trackBecomeHostClick("/become-a-host")
                      trackMetaEvent(
                        "become_host_click",
                        {
                          content_name: "become_a_host",
                          source: "nav",
                        },
                        { custom: true }
                      )
                    }}
                  >
                    Become a host
                  </Link>
                </Button>
              ) : null}
              <Link href={loginHref} className={`text-sm ${desktopLinkColor}`}>
                Log in
              </Link>
              <Button asChild className="rounded-full bg-[#C75B3A] px-5 text-white hover:bg-[#B45033]">
                <Link href={signupHref}>Sign up</Link>
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
    <AppTabBar loggedIn={loggedIn} isHost={isHost} unreadMessages={unreadCount} />
    </>
  )
}
