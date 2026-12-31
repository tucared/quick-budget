"use client"

import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { ExpenseWithDetails, Category, Expense, BudgetSummary } from "@/lib/types"
import { useExpenseSubscription, type ExpenseChangeEvent } from "@/lib/hooks/use-expense-subscription"
import { useKeptPage } from "@/lib/hooks/use-kept-page"
import { useReloads } from "@/lib/hooks/use-reloads"
import { usePageView } from "@/lib/hooks/use-page-view"
import { EditExpenseView } from "@/components/edit-expense-view"
import { ExpenseForm } from "@/components/expense-form"
import { ExpenseListClient } from "@/components/expense-list-client"
import { fetchExpensePage, fetchExpensesById } from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { nextExpenseRows, reloadSize, resumeExpenseRows, startExpenseRows, type ExpenseRows } from "@/lib/expense-rows"
import { answered, askedFor, isNewest, nextNumber, startOrder } from "@/lib/load-order"
import { createClient } from "@/lib/supabase"

// The list as it was left, by the first page it began with. Next keeps only that
// page, so what was saved since would seem lost until the reload.
const leftRows = new WeakMap<ExpenseWithDetails[], ExpenseRows>()

interface ExpensesPageClientProps {
  initialExpenses: ExpenseWithDetails[]
  initialCategories: Category[]
  initialTopCategoryIds: string[]
  initialBudgets: { month: string; rows: BudgetSummary[] } | null
}

export function ExpensesPageClient({
  initialExpenses,
  initialCategories,
  initialTopCategoryIds,
  initialBudgets,
}: ExpensesPageClientProps) {
  const [state, dispatch] = useReducer(
    nextExpenseRows,
    initialExpenses,
    (firstPage) => {
      const left = leftRows.get(firstPage)
      return left ? resumeExpenseRows(left) : startExpenseRows(firstPage)
    }
  )
  const { rows, cursor } = state
  useEffect(() => { leftRows.set(initialExpenses, state) }, [initialExpenses, state])
  const { view, open, back } = usePageView()
  // Bumped on every change to an expense, here or elsewhere: the form refreshes its
  // budget preview, and the list its search results.
  const [refreshSignal, setRefreshSignal] = useState(0)

  // Set while the list may be old because its reload failed.
  const [reloadError, setReloadError] = useState("")

  // A refresh, such as after the sync on opening the app, brings the first page
  // again. Taken as news, so that the pages loaded since stay, unless they are old.
  const [fromServer, setFromServer] = useState(initialExpenses)
  if (fromServer !== initialExpenses) {
    setFromServer(initialExpenses)
    dispatch({ type: reloadError ? "reloaded" : "changed", rows: initialExpenses })
    setReloadError("")
  }

  // The cursor whose next page was asked for, so that it is asked for once.
  const loadingAfter = useRef<ExpenseWithDetails | null>(null)

  // Reloads can overlap, on coming back to the app: an older answer must not replace a newer.
  const reloads = useRef(startOrder(false))

  const reload = useCallback(async () => {
    const number = nextNumber()
    reloads.current = askedFor(reloads.current, number)
    // No next page of the old list meanwhile: the reload would take it away again.
    loadingAfter.current = cursor
    const { data, error } = await fetchExpensePage(createClient(), null, reloadSize(state))
    if (data) {
      const order = answered(reloads.current, number)
      if (!order) return
      reloads.current = order
      dispatch({ type: "reloaded", rows: data, askedWith: state })
      setReloadError("")
    } else if (isNewest(reloads.current, number)) {
      loadingAfter.current = null
      setReloadError(`This list may be out of date. ${getErrorMessage(error)}`)
    }
  }, [state, cursor])

  const kept = useKeptPage(initialExpenses)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it sets state only once the answer is in
    if (kept) reload()
  }, [initialExpenses]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleLoadMore = useCallback(async () => {
    if (!cursor || loadingAfter.current === cursor) return
    // First what is missing at the top.
    if (reloadError) return reload()
    loadingAfter.current = cursor
    const { asked } = reloads.current
    const { data, error } = await fetchExpensePage(createClient(), cursor)
    // A reload began meanwhile, for the list without this page: it would take the page
    // away again. The list asks for it again after the reload.
    if (reloads.current.asked !== asked) return
    if (data) dispatch({ type: "page", after: cursor, rows: data })
    else {
      loadingAfter.current = null
      console.error("Failed to load more expenses:", error)
    }
  }, [cursor, reloadError, reload])

  // Shows what this page saved itself, new or edited, without waiting for
  // Realtime, which may not be connected yet. save_expense refuses synced expenses.
  const handleExpenseSaved = useCallback((saved: Expense[]) => {
    dispatch({ type: "changed", rows: saved.map((row) => ({ ...row, syncedFrom: null })) })
    setRefreshSignal((n) => n + 1)
  }, [])

  const handleExpenseDeleted = useCallback((ids: string[]) => {
    dispatch({ type: "deleted", ids })
    setRefreshSignal((n) => n + 1)
  }, [])

  const handleEdit = useCallback((id: string) => open("expense", id), [open])

  // Handle realtime events: other members' changes, and an echo of our own
  const handleRealtimeEvent = useCallback((event: ExpenseChangeEvent) => {
    if (event.type === "DELETE") dispatch({ type: "deleted", ids: [(event.old as Expense).id] })
    else dispatch({ type: "changed", rows: [event.new as Expense] })
    setRefreshSignal((n) => n + 1)
  }, [])

  // Nobody said what changed while the app was in the background or offline.
  const { reloadSoon } = useReloads(() => {
    reload()
    setRefreshSignal((n) => n + 1)
  })
  useExpenseSubscription(handleRealtimeEvent, reloadSoon)

  // A broadcast doesn't say whether the expense is synced. Ask for those rows.
  const unsureIds = rows.filter((row) => row.syncedFrom === undefined).map((row) => row.id).join()
  useEffect(() => {
    if (!unsureIds) return
    fetchExpensesById(createClient(), unsureIds.split(",")).then(({ data, error }) => {
      if (data) dispatch({ type: "changed", rows: data })
      else console.error("Failed to check for synced expenses:", error)
    })
  }, [unsureIds])

  return (
    <>
      {view?.name === "expense" && (
        <EditExpenseView
          key={view.id}
          expenseId={view.id}
          known={rows}
          categories={initialCategories}
          onBack={back}
          onSaved={handleExpenseSaved}
          onDeleted={handleExpenseDeleted}
        />
      )}

      {/* Hidden, not gone: what is typed in the form, the pages loaded and the search stay. */}
      <div hidden={view?.name === "expense"}>
        {/* Expense Form */}
        <div className="mb-6">
          <ExpenseForm
            onSaved={handleExpenseSaved}
            categories={initialCategories}
            topCategoryIds={initialTopCategoryIds}
            initialBudgets={initialBudgets}
            externalRefreshSignal={refreshSignal}
          />
        </div>

        {reloadError && (
          <div className="mb-3 p-3 text-sm text-destructive bg-destructive/10 rounded-md">
            {reloadError}
          </div>
        )}

        {/* Recent Expenses List */}
        <ExpenseListClient
          expenses={rows}
          categories={initialCategories}
          hasMore={cursor !== null}
          onLoadMore={handleLoadMore}
          onEdit={handleEdit}
          onDeleted={handleExpenseDeleted}
          refreshSignal={refreshSignal}
        />
      </div>
    </>
  )
}
