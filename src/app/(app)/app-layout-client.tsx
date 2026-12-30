"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import Link from "next/link"
import { createClient } from "@/lib/supabase"
import { clearStorageKeys, type UserData } from "@/lib/types"
import { Receipt, Wallet, Settings, LogOut, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { UserProvider } from "@/lib/contexts/user-context"
import { useKeyboardVisible } from "@/lib/hooks/use-keyboard-visible"
import { FrameErrorContext } from "@/lib/hooks/use-save-error"
import { FOOTER_ID, getScroller, SCROLLER_ID } from "@/lib/app-shell"

const tabs = [
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/budget", label: "Budget", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
] as const

// Auto-sync the linked tricount once per browser session (this sessionStorage
// gate), backed by a server-side `auto: true` throttle that also skips links
// reconciled in the last 10 min across both partners and all tabs/devices — so
// the undocumented Tricount API isn't re-hit on every reload. The endpoint
// no-ops quickly when no tricount is connected. Refreshes the route tree only
// when the reconcile actually changed something, so it's cheap on a steady state.
function useTricountAutoSync() {
  const router = useRouter()
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    try {
      if (sessionStorage.getItem("qb:tricount-autosynced")) return
      sessionStorage.setItem("qb:tricount-autosynced", "1")
    } catch {
      // sessionStorage unavailable — fall through and sync this load.
    }
    void (async () => {
      try {
        const res = await fetch("/api/tricount/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ auto: true }),
        })
        if (!res.ok) return
        const data = await res.json()
        const changed = (data?.results ?? []).some(
          (r: { result?: { created: number; updated: number; deleted: number } }) =>
            r.result && (r.result.created > 0 || r.result.updated > 0 || r.result.deleted > 0)
        )
        if (changed) router.refresh()
      } catch {
        // Best-effort background sync; ignore failures.
      }
    })()
  }, [router])
}

export default function AppLayoutClient({
  children,
  initialUser,
}: {
  children: React.ReactNode
  initialUser: UserData | null
}) {
  const router = useRouter()
  const pathname = usePathname()
  const isKeyboardVisible = useKeyboardVisible()
  const [error, setError] = useState("")
  useTricountAutoSync()

  // Another tab starts at its top: Next only sees to that for the window.
  const scrolledFor = useRef(pathname)
  useLayoutEffect(() => {
    if (scrolledFor.current !== pathname) getScroller()?.scrollTo(0, 0)
    scrolledFor.current = pathname
  }, [pathname])

  // Safari moves the whole page up for the keyboard. The frame already shrinks to
  // what is left, so undo that, and keep in sight what is being typed in.
  useEffect(() => {
    window.scrollTo(0, 0)
    if (isKeyboardVisible) document.activeElement?.scrollIntoView({ block: "center" })
  }, [isKeyboardVisible])

  const handleLogout = async () => {
    clearStorageKeys()
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push("/")
    router.refresh()
  }

  return (
    <UserProvider initialUser={initialUser}>
      {/* The page doesn't scroll, only what is between the bars: see lib/app-shell.ts */}
      <div className="flex flex-col overflow-hidden bg-background" style={{ height: "var(--visible-vh, 100dvh)" }}>
        {/* Top bar */}
        <header className="shrink-0 bg-foreground text-primary-foreground">
          <div className="container mx-auto px-4 py-3 flex items-center justify-between">
            <h1 className="text-sm font-semibold">Quick Budget</h1>
            <button
              onClick={handleLogout}
              className="text-primary-foreground/60 hover:text-primary-foreground transition-colors p-1"
              aria-label="Log out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="shrink-0 flex items-center gap-2 pl-4 pr-2 text-sm text-destructive bg-destructive/10">
            <span className="flex-1 py-3">{error}</span>
            <Button variant="ghost" size="icon" onClick={() => setError("")} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Page content */}
        <div id={SCROLLER_ID} className="relative flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
          <FrameErrorContext value={setError}>{children}</FrameErrorContext>
        </div>

        {/* The main button of a view (ViewFooter) */}
        <div id={FOOTER_ID} className="shrink-0" />

        {/* Bottom tab bar — hidden when mobile keyboard is open */}
        {!isKeyboardVisible && <nav className="shrink-0 bg-card border-t">
          <div className="flex">
            {tabs.map(({ href, label, icon: Icon }) => {
              // Passkeys is opened from Settings, though its address is not under it.
              const isActive =
                pathname === href ||
                pathname.startsWith(`${href}/`) ||
                (href === "/settings" && pathname === "/passkeys")
              return (
                <Link
                  key={href}
                  href={href}
                  // The list holds no amounts, so it can be fetched ahead.
                  prefetch={href === "/settings" || undefined}
                  className={`flex-1 flex flex-col items-center gap-0.5 py-2 text-[11px] transition-colors ${
                    isActive
                      ? "text-accent font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {label}
                </Link>
              )
            })}
          </div>
        </nav>}
      </div>
    </UserProvider>
  )
}
