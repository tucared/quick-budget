"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { format, subDays } from "date-fns"
import { Search, X } from "lucide-react"
import type { Expense, ExpenseListItem, ExpenseWithDetails, Category } from "@/lib/types"
import { isSplitGroup } from "@/lib/types"
import { groupSplitSiblings, partitionSplitSiblings } from "@/lib/split-utils"
import { useToday } from "@/lib/contexts/today-context"
import { parseLocalDate } from "@/lib/date-utils"
import { useExpenseDelete } from "@/lib/hooks/use-expense-delete"
import { ExpenseCard, SplitExpenseCard } from "@/components/expense-card"
import { EditExpenseDialog } from "@/components/edit-expense-dialog"
import { Input } from "@/components/ui/input"
import { createClient } from "@/lib/supabase"
import { getErrorMessage } from "@/lib/error-handler"

interface ExpenseListClientProps {
  expenses: ExpenseWithDetails[]
  categories: Category[]
  hasMore: boolean
  /** expense id → tricount title for rows mirrored by sync (read-only, tagged). */
  syncedExpenseTitles?: Record<string, string>
  onLoadMore: () => Promise<void>
  onExpenseUpdated?: (updated: Expense[]) => void
  onExpenseDeleted?: (ids: string[]) => void
}

const SEARCH_LIMIT = 50

// Strip PostgREST and ILIKE special characters so user input can be embedded
// safely into a .or() filter. Users don't search with these.
function sanitizeQuery(q: string) {
  return q.replace(/[%_,()\\:*]/g, "").trim()
}

export function ExpenseListClient({
  expenses,
  categories: categoryList,
  hasMore,
  syncedExpenseTitles,
  onLoadMore,
  onExpenseUpdated,
  onExpenseDeleted,
}: ExpenseListClientProps) {
  const categories = useMemo(() => {
    const map = new Map<string, Category>()
    categoryList.forEach((cat) => map.set(cat.id, cat))
    return map
  }, [categoryList])

  const syncedTitles = syncedExpenseTitles ?? {}

  // Flag map keyed by category id, used to identify the allowance sibling.
  const categoryExcludeFlags = useMemo(() => {
    const map = new Map<string, boolean>()
    categoryList.forEach((cat) => map.set(cat.id, cat.exclude_from_budget_total))
    return map
  }, [categoryList])

  const [editingExpenses, setEditingExpenses] = useState<ExpenseWithDetails[] | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchInput, setSearchInput] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  // Bumped after an edit or delete, so open search results are fetched again.
  const [searchRefresh, setSearchRefresh] = useState(0)
  const [searchData, setSearchData] = useState<{ query: string; results: ExpenseWithDetails[] } | null>(null)

  const sentinelRef = useRef<HTMLDivElement>(null)
  const loadMoreRef = useRef(onLoadMore)
  useEffect(() => { loadMoreRef.current = onLoadMore }, [onLoadMore])

  // Latest-pool ref so handleEdit stays referentially stable across renders
  // (otherwise every change to `expenses` would invalidate the memoized
  // ExpenseCard children). Updated inside an effect — refs must not be
  // written during render per react-hooks/refs.
  const editPoolRef = useRef<ExpenseWithDetails[]>(expenses)

  const handleSaved = useCallback((updated: Expense[]) => {
    onExpenseUpdated?.(updated)
    setSearchRefresh((n) => n + 1)
  }, [onExpenseUpdated])
  const handleDeleted = useCallback((ids: string[]) => {
    onExpenseDeleted?.(ids)
    setSearchRefresh((n) => n + 1)
  }, [onExpenseDeleted])

  const closeSearch = () => {
    setSearchInput("")
    setSearchOpen(false)
  }

  const {
    showingDeleteId,
    deletingIds,
    deleteError,
    handleCardClick,
    handleDelete,
    clearDeletingId,
    setDeleteError: setActionError,
  } = useExpenseDelete(handleDeleted)

  // Debounce raw input → committed search query
  useEffect(() => {
    const handle = setTimeout(() => setSearchQuery(searchInput.trim()), 200)
    return () => clearTimeout(handle)
  }, [searchInput])

  // Run search against Supabase when query changes. State is only set
  // inside async callbacks to avoid cascading renders during the effect.
  useEffect(() => {
    if (!searchQuery) return

    let cancelled = false
    const q = sanitizeQuery(searchQuery)

    if (!q) {
      Promise.resolve().then(() => {
        if (!cancelled) setSearchData({ query: searchQuery, results: [] })
      })
      return () => { cancelled = true }
    }

    const matchingCategoryIds = categoryList
      .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
      .map((c) => c.id)

    const filters = [`description.ilike.%${q}%`]
    if (matchingCategoryIds.length > 0) {
      filters.push(`category_id.in.(${matchingCategoryIds.join(",")})`)
    }

    const supabase = createClient()
    supabase
      .from("expenses")
      .select("*")
      .or(filters.join(","))
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(SEARCH_LIMIT)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.error("Failed to search expenses:", error)
          setSearchData({ query: searchQuery, results: [] })
        } else {
          setSearchData({ query: searchQuery, results: (data ?? []) as ExpenseWithDetails[] })
        }
      })

    return () => { cancelled = true }
  }, [searchQuery, categoryList, searchRefresh])

  // Derived search-mode flags — avoid storing redundant state.
  const isSearchMode = searchQuery !== ""
  const resultsForCurrentQuery = searchData?.query === searchQuery ? searchData.results : null
  const searching = isSearchMode && resultsForCurrentQuery === null

  // Keep the lookup pool current without rebuilding handleEdit's identity.
  useEffect(() => {
    editPoolRef.current = resultsForCurrentQuery ?? expenses
  }, [resultsForCurrentQuery, expenses])

  const handleEdit = useCallback(async (expenseId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const exp = editPoolRef.current.find((ex) => ex.id === expenseId)
    if (!exp) return
    if (!exp.split_group_id) {
      setEditingExpenses([exp])
      return
    }
    let siblings = editPoolRef.current.filter(
      (ex) => ex.split_group_id === exp.split_group_id,
    )
    if (siblings.length < 2) {
      // The other half isn't on screen: a search by category finds only one,
      // and a page can end between them. Never edit half a split.
      const { data, error } = await createClient()
        .from("expenses")
        .select("*")
        .eq("split_group_id", exp.split_group_id)
      if (error) {
        setActionError(getErrorMessage(error))
        return
      }
      siblings = data ?? []
    }
    setEditingExpenses(siblings.length >= 2 ? siblings.slice(0, 2) : [exp])
  }, [setActionError])

  // Infinite scroll: trigger onLoadMore when sentinel enters viewport.
  // Disabled while searching — search owns its own result set.
  useEffect(() => {
    if (isSearchMode) return
    if (!hasMore) return
    const node = sentinelRef.current
    if (!node) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMoreRef.current()
        }
      },
      { rootMargin: "200px" }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, isSearchMode, expenses.length])

  // Clean up deleting animation state when expense is removed from list (via realtime DELETE)
  useEffect(() => {
    if (deletingIds.size === 0) return
    const pool = resultsForCurrentQuery ?? expenses
    const expenseIds = new Set(pool.map((e) => e.id))
    deletingIds.forEach((id) => {
      if (!expenseIds.has(id)) {
        clearDeletingId(id)
      }
    })
  }, [expenses, resultsForCurrentQuery, deletingIds, clearDeletingId])

  const visibleExpenses = useMemo(
    () => (isSearchMode ? (resultsForCurrentQuery ?? []) : expenses),
    [isSearchMode, resultsForCurrentQuery, expenses],
  )
  const visibleItems: ExpenseListItem[] = useMemo(
    () => groupSplitSiblings(visibleExpenses),
    [visibleExpenses],
  )

  const today = useToday()
  const yesterday = format(subDays(parseLocalDate(today), 1), "yyyy-MM-dd")

  // Group items by date (using the primary row's date for split groups).
  const groupedItems: { label: string; items: ExpenseListItem[] }[] = []
  const seenDates = new Map<string, number>()

  for (const item of visibleItems) {
    const sampleExpense = isSplitGroup(item) ? item.siblings[0] : item
    const dateKey = sampleExpense.expense_date
    if (!seenDates.has(dateKey)) {
      let label: string
      if (dateKey === today) label = "Today"
      else if (dateKey === yesterday) label = "Yesterday"
      else label = format(parseLocalDate(dateKey), "EEE, MMM d")
      seenDates.set(dateKey, groupedItems.length)
      groupedItems.push({ label, items: [] })
    }
    groupedItems[seenDates.get(dateKey)!].items.push(item)
  }

  const isEmpty = visibleItems.length === 0

  return (
    <div>
      <div className="flex items-center justify-between mb-3 px-1 gap-2 min-h-9">
        {searchOpen ? (
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              inputMode="search"
              autoComplete="off"
              autoFocus
              placeholder="Search description or category"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") closeSearch() }}
              className="pl-9 pr-9 h-9"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label="Close search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded-md hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <h2 className="text-base font-semibold">Recent expenses</h2>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search expenses"
              className="p-1.5 -mr-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-accent"
            >
              <Search className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {isSearchMode && !searching && (
        <div className="text-xs text-muted-foreground mb-3 px-1">
          {visibleExpenses.length}{visibleExpenses.length === SEARCH_LIMIT ? "+" : ""} match{visibleExpenses.length === 1 ? "" : "es"} for &ldquo;{searchQuery}&rdquo;
        </div>
      )}

      {deleteError && (
        <div className="mb-3 p-3 text-sm text-destructive bg-destructive/10 rounded-md">
          {deleteError}
        </div>
      )}

      {isEmpty && !searching && (
        <div className="text-center py-8 text-muted-foreground">
          {isSearchMode ? (
            <p className="text-sm">No expenses match &ldquo;{searchQuery}&rdquo;</p>
          ) : (
            <>
              <p className="text-lg font-medium mb-2">No expenses yet</p>
              <p className="text-sm">Add your first expense using the form above</p>
            </>
          )}
        </div>
      )}

      {searching && isEmpty && (
        <div className="text-center py-8 text-sm text-muted-foreground">Searching…</div>
      )}

      {groupedItems.map(({ label, items }) => (
        <div key={label} className="mb-4">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70 mb-1.5 px-1">
            {label}
          </div>
          <div className="divide-y divide-border">
            {items.map((item) => {
              if (isSplitGroup(item)) {
                const { primary, overflow } = partitionSplitSiblings(item, categoryExcludeFlags)
                const isAnyDeleting = deletingIds.has(primary.id) || deletingIds.has(overflow.id)
                return (
                  <SplitExpenseCard
                    key={item.splitGroupId}
                    primary={primary}
                    overflow={overflow}
                    primaryCategory={primary.category_id ? categories.get(primary.category_id) : null}
                    overflowCategory={overflow.category_id ? categories.get(overflow.category_id) : null}
                    isShowingDelete={showingDeleteId === primary.id}
                    isDeleting={isAnyDeleting}
                    onCardClick={handleCardClick}
                    onEdit={handleEdit}
                    onDelete={(_id, e) => handleDelete(primary, e)}
                  />
                )
              }
              return (
                <ExpenseCard
                  key={item.id}
                  expense={item}
                  category={item.category_id ? categories.get(item.category_id) : null}
                  isShowingDelete={showingDeleteId === item.id}
                  isDeleting={deletingIds.has(item.id)}
                  importedFrom={syncedTitles[item.id] ?? null}
                  onCardClick={handleCardClick}
                  onEdit={handleEdit}
                  onDelete={(_id, e) => handleDelete(item, e)}
                />
              )
            })}
          </div>
        </div>
      ))}

      {!isSearchMode && hasMore && (
        <div ref={sentinelRef} className="py-4 text-center">
          <button
            onClick={() => loadMoreRef.current()}
            className="px-4 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground border border-border rounded-md hover:bg-accent transition-colors"
          >
            Load older
          </button>
        </div>
      )}

      <EditExpenseDialog
        open={editingExpenses !== null}
        onOpenChange={(open) => { if (!open) setEditingExpenses(null) }}
        siblings={editingExpenses}
        categories={categoryList}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
      />
    </div>
  )
}
