"use client"

import { useEffect, useRef } from "react"
import { useRouter, usePathname } from "next/navigation"
import Link from "next/link"
import type { UserData } from "@/lib/types"
import { UserProvider } from "@/lib/contexts/user-context"
import { useKeyboardVisible } from "@/lib/hooks/use-keyboard-visible"
import { cn } from "@/lib/utils"

/** `also`: the pages that are opened from a tab, and belong to it. */
const tabs = [
  { href: "/expenses", label: "Expenses", also: [] },
  { href: "/budget", label: "Budget", also: [] },
  { href: "/settings", label: "Settings", also: ["/settings/categories", "/sync", "/passkeys"] },
]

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
  const pathname = usePathname()
  const isKeyboardVisible = useKeyboardVisible()
  useTricountAutoSync()

  return (
    <UserProvider initialUser={initialUser}>
      <div className="min-h-screen pb-12">{children}</div>

      {/* Hidden while a phone's keyboard is open */}
      {!isKeyboardVisible && (
        <nav className="fixed inset-x-0 bottom-0 z-10 border-t bg-background">
          <div className="mx-auto flex max-w-md">
            {tabs.map(({ href, label, also }) => {
              const isActive = pathname === href || also.includes(pathname)
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-11 flex-1 items-center justify-center",
                    isActive ? "font-medium" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </Link>
              )
            })}
          </div>
        </nav>
      )}
    </UserProvider>
  )
}
