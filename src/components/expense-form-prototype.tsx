"use client"

// PROTOTYPE, throwaway, never merge. Question: which layout of logging an expense
// keeps "Save Expense" above an Android keyboard, also for a split expense?
// Layouts of the new-expense form on /expenses, switched with `?variant=`.
// Nothing is saved while this is in place.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { ViewFooter } from "@/components/view-footer"
import { usePageView } from "@/lib/hooks/use-page-view"
import { cn } from "@/lib/utils"

export const VARIANTS = [
  { key: "now", name: "Now" },
  { key: "A", name: "Your order" },
  { key: "B", name: "Save pinned" },
  { key: "C", name: "Pin on typing" },
  { key: "D", name: "Dense" },
] as const
export type Variant = (typeof VARIANTS)[number]["key"]

export function useVariant(): Variant {
  const asked = useSearchParams().get("variant")
  return VARIANTS.find((v) => v.key === asked)?.key ?? "A"
}

// The app's own hook sets --visible-vh while the keyboard is open. Read that.
function useKeyboardOpen() {
  return useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange)
      observer.observe(document.documentElement, { attributeFilter: ["style"] })
      return () => observer.disconnect()
    },
    () => !!document.documentElement.style.getPropertyValue("--visible-vh"),
    () => false,
  )
}

export interface FormPieces {
  notices: ReactNode
  amount: ReactNode
  /** The tiles, without the bars. `oneRow`: five and "…". */
  categories: (oneRow: boolean) => ReactNode
  budgets: ReactNode
  description: ReactNode
  date: ReactNode
  save: ReactNode
}

export function PrototypeForm({ variant, pieces }: { variant: Variant; pieces: FormPieces }) {
  const { notices, amount, categories, budgets, description, date, save } = pieces
  const keyboardOpen = useKeyboardOpen()
  // The form stays mounted, hidden, behind an opened expense: no Save of its own then.
  const { view } = usePageView()
  const pinned = !view && (variant === "B" || (variant === "C" && keyboardOpen))

  let layout: ReactNode
  if (variant === "now") {
    layout = (
      <>
        {amount}
        <div>{categories(false)}{budgets}</div>
        {description}
        {date}
      </>
    )
  } else if (variant === "D") {
    // Typed fields in one box, the two bars of a split in one, less air.
    layout = (
      <div className="-mt-3 space-y-2">
        <div className="[&>div:first-child>div]:h-14 [&>div:first-child>div]:rounded-b-none [&_textarea]:rounded-t-none [&_textarea]:border-t-0">
          {amount}
          {description}
        </div>
        <div className="[&_.space-y-2]:space-y-0 [&_.space-y-2>div+div]:rounded-t-none [&_.space-y-2>div+div]:border-t-0 [&_.space-y-2>div:has(+div)]:rounded-b-none">
          {categories(true)}
          {budgets}
        </div>
        {date}
      </div>
    )
  } else {
    layout = (
      <>
        {amount}
        {description}
        <div>{categories(true)}{budgets}</div>
        {date}
      </>
    )
  }

  return (
    <>
      {notices}
      {layout}
      {pinned ? <ViewFooter>{save}</ViewFooter> : <div className={cn(variant === "D" && "!mt-2")}>{save}</div>}
      <Switcher current={variant} />
    </>
  )
}

// Over the top bar, so that it covers nothing of what is being judged.
function Switcher({ current }: { current: Variant }) {
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const index = VARIANTS.findIndex((v) => v.key === current)
  const go = (step: number) => {
    const next = VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]
    const url = new URL(window.location.href)
    url.searchParams.set("variant", next.key)
    router.replace(url.pathname + url.search, { scroll: false })
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the portal needs the document
    setMounted(true)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement?.matches("input, textarea, [contenteditable]")) return
      if (e.key === "ArrowLeft") go(-1)
      if (e.key === "ArrowRight") go(1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!mounted || process.env.NEXT_PUBLIC_VERCEL_ENV === "production") return null
  return (
    <div className="fixed left-1/2 top-1.5 z-50 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-accent px-1 text-xs font-semibold text-accent-foreground shadow-lg">
      <button type="button" className="p-2" onClick={() => go(-1)} aria-label="Previous layout">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="w-32 text-center">
        {current === "now" ? "Now" : `${current} · ${VARIANTS[index].name}`}
      </span>
      <button type="button" className="p-2" onClick={() => go(1)} aria-label="Next layout">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  )
}
