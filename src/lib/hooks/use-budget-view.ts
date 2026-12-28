"use client"

import { useCallback, useLayoutEffect, useRef } from "react"
import { useSearchParams } from "next/navigation"

/** What the budget page shows: the month, one of its categories, or adding funds to one. */
export type BudgetView = { name: "month" } | { name: "category" | "add-funds"; categoryId: string }

const PARAMS = { category: "category", "add-funds": "add" } as const

/**
 * The view is in the URL, so that the phone's Back closes a category instead of
 * leaving the budget. Opening one asks the server nothing: the page has the whole
 * month already.
 */
export function useBudgetView() {
  const searchParams = useSearchParams()
  const addTo = searchParams.get(PARAMS["add-funds"])
  const category = searchParams.get(PARAMS.category)
  const view: BudgetView = addTo
    ? { name: "add-funds", categoryId: addTo }
    : category
      ? { name: "category", categoryId: category }
      : { name: "month" }

  const open = useCallback((name: "category" | "add-funds", categoryId: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set(PARAMS[name], categoryId)
    // Marked, so that `back` knows there is an entry of ours to go back to, also after a reload.
    window.history.pushState({ budgetView: true }, "", url)
  }, [])

  const back = useCallback(() => {
    if (window.history.state?.budgetView) return window.history.back()
    // Opened by its address: what is before it isn't this page.
    const url = new URL(window.location.href)
    Object.values(PARAMS).forEach((param) => url.searchParams.delete(param))
    window.history.replaceState(null, "", url)
  }, [])

  // A category starts at its top, and the month returns to where it was.
  const monthScroll = useRef(0)
  const isMonth = view.name === "month"
  const key = isMonth ? "month" : `${view.name} ${view.categoryId}`
  useLayoutEffect(() => {
    window.scrollTo(0, isMonth ? monthScroll.current : 0)
    if (!isMonth) return
    const remember = () => { monthScroll.current = window.scrollY }
    window.addEventListener("scroll", remember, { passive: true })
    return () => window.removeEventListener("scroll", remember)
  }, [key, isMonth])

  return { view, open, back }
}
