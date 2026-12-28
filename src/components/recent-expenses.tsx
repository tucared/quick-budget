"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import { ExpenseList } from "@/components/expense-list"
import { Button } from "@/components/ui/button"
import { Field, Panel } from "@/components/ui/panel"
import { SectionLabel } from "@/components/ui/row"
import { searchExpenses, SEARCH_LIMIT } from "@/lib/client/data"
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value"
import { createClient } from "@/lib/supabase"
import type { Category, Expense, ExpenseWithDetails } from "@/lib/types"

interface RecentExpensesProps {
  expenses: ExpenseWithDetails[]
  categories: Category[]
  hasMore: boolean
  onLoadMore: () => Promise<void>
  onSaved: (saved: Expense[]) => void
  onDeleted: (ids: string[]) => void
}

/** All expenses, loaded page by page while scrolling, or those that match a search. */
export function RecentExpenses({ expenses, categories, hasMore, onLoadMore, onSaved, onDeleted }: RecentExpensesProps) {
  const [typed, setTyped] = useState<string | null>(null) // null: the search is closed
  const query = useDebouncedValue(typed?.trim() ?? "", 200)
  const isSearch = typed !== null && query !== ""
  // Counts edits and deletes, so that open results are fetched again.
  const [changes, setChanges] = useState(0)
  const [found, setFound] = useState<{ query: string; expenses: ExpenseWithDetails[] } | null>(null)

  useEffect(() => {
    if (!isSearch) return
    let cancelled = false
    searchExpenses(createClient(), query, categories).then(({ data, error }) => {
      if (cancelled) return
      if (error) console.error("Failed to search expenses:", error)
      setFound({ query, expenses: data ?? [] })
    })
    return () => { cancelled = true }
  }, [isSearch, query, categories, changes])

  const results = isSearch && found?.query === query ? found.expenses : null

  const saved = useCallback((rows: Expense[]) => {
    onSaved(rows)
    setChanges((n) => n + 1)
  }, [onSaved])
  const deleted = useCallback((ids: string[]) => {
    onDeleted(ids)
    setChanges((n) => n + 1)
  }, [onDeleted])

  // Loads the next page when the end of the list comes near. Observed again when the
  // list changes: only that tells an end that stayed in view to ask for more.
  const endRef = useRef<HTMLDivElement>(null)
  const loadMoreRef = useRef(onLoadMore)
  useEffect(() => { loadMoreRef.current = onLoadMore }, [onLoadMore])
  useEffect(() => {
    const end = endRef.current
    if (isSearch || !hasMore || !end) return
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) void loadMoreRef.current() },
      { rootMargin: "200px" }
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [hasMore, isSearch, expenses])

  const message = isSearch
    ? results === null
      ? "Searching…"
      : results.length === 0
        ? `Nothing matches “${query}”`
        : `${results.length}${results.length === SEARCH_LIMIT ? "+" : ""} for “${query}”`
    : expenses.length === 0 && "No expenses yet"

  return (
    <section className="mt-6">
      {typed === null ? (
        <SectionLabel
          action={
            <Button variant="ghost" size="icon" className="-mr-3.5" aria-label="Search expenses" onClick={() => setTyped("")}>
              <Search />
            </Button>
          }
        >
          Expenses
        </SectionLabel>
      ) : (
        <Panel className="mb-2">
          <Field className="pr-0">
            <input
              className="h-11 w-full min-w-0 bg-transparent placeholder:text-muted-foreground"
              inputMode="search"
              autoComplete="off"
              autoFocus
              placeholder="Description or category"
              aria-label="Search expenses"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setTyped(null) }}
            />
            <Button variant="ghost" size="icon" aria-label="Close search" onClick={() => setTyped(null)}>
              <X />
            </Button>
          </Field>
        </Panel>
      )}
      {message && <p className="py-2 text-xs text-muted-foreground">{message}</p>}
      <ExpenseList
        expenses={isSearch ? (results ?? []) : expenses}
        categories={categories}
        onSaved={saved}
        onDeleted={deleted}
      />
      {!isSearch && hasMore && (
        <div ref={endRef} className="pt-4">
          <Button variant="outline" className="w-full" onClick={() => void onLoadMore()}>Load older</Button>
        </div>
      )}
    </section>
  )
}
