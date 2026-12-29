"use client"

import { useCallback, useLayoutEffect, useRef } from "react"
import { useSearchParams } from "next/navigation"

// The one on top first: an expense, or adding funds, can open from a category.
const NAMES = ["expense", "add-funds", "edit-budget", "category"] as const
type ViewName = (typeof NAMES)[number]

/** What a page shows instead of itself: one thing of it, by its id. */
export interface PageView {
  name: ViewName
  id: string
}

/**
 * Pages inside a page, such as a category on the budget page. Which one is open is in
 * the URL, so that the phone's Back closes it instead of leaving the page. Opening
 * one asks the server nothing.
 */
export function usePageView() {
  const searchParams = useSearchParams()
  const name = NAMES.find((n) => searchParams.has(n))
  const view: PageView | null = name ? { name, id: searchParams.get(name)! } : null
  const key = view ? `${view.name} ${view.id}` : ""

  // Each keeps where it was scrolled, for when it is shown again. A new one starts at its top.
  const scrolled = useRef(new Map<string, number>())
  const shown = useRef<string | null>(null)
  useLayoutEffect(() => {
    shown.current = key
    const positions = scrolled.current
    window.scrollTo(0, positions.get(key) ?? 0)
    const remember = () => { positions.set(key, window.scrollY) }
    window.addEventListener("scroll", remember, { passive: true })
    return () => {
      shown.current = null
      window.removeEventListener("scroll", remember)
    }
  }, [key])

  const open = useCallback((name: ViewName, id = "1") => {
    scrolled.current.delete(`${name} ${id}`)
    const url = new URL(window.location.href)
    url.searchParams.set(name, id)
    // Marked, so that `back` knows there is an entry of ours to go back to, also after a reload.
    window.history.pushState({ pageView: true }, "", url)
  }, [])

  // Closes the view it was given to, once. After saving, or on a second tap, that one
  // can be closed already, and going back again would leave the page.
  const back = useCallback(() => {
    if (shown.current !== key) return
    shown.current = null
    if (window.history.state?.pageView) return window.history.back()
    // Opened by its address: what is before it isn't this page.
    const url = new URL(window.location.href)
    NAMES.forEach((n) => url.searchParams.delete(n))
    window.history.replaceState(null, "", url)
  }, [key])

  return { view, open, back }
}
