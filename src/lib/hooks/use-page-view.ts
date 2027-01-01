"use client"

import { useCallback, useLayoutEffect, useRef } from "react"
import { useSearchParams } from "next/navigation"
import { getScroller } from "@/lib/app-shell"

// The one on top first: an expense, or adding funds, can open from a category.
const NAMES = ["expense", "add-funds", "edit-budget", "category", "template", "category-order"] as const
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
  // Not when the page wakes up, though: it can be scrolled already, and a tap would miss.
  const scrolledFor = useRef(key)
  const shown = useRef<string | null>(null)
  useLayoutEffect(() => {
    shown.current = key
    const positions = scrolled.current
    const scroller = getScroller()
    if (scrolledFor.current !== key) scroller?.scrollTo(0, positions.get(key) ?? 0)
    scrolledFor.current = key
    const remember = () => { positions.set(key, scroller!.scrollTop) }
    scroller?.addEventListener("scroll", remember, { passive: true })
    return () => {
      shown.current = null
      scroller?.removeEventListener("scroll", remember)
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
    // Opened by its address, or Next dropped our mark in a refresh. What is before it
    // may not be this page. A view under it stays.
    const url = new URL(window.location.href)
    if (name) url.searchParams.delete(name)
    window.history.replaceState(null, "", url)
  }, [key, name])

  return { view, open, back }
}
