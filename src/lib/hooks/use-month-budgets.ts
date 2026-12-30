import { useCallback, useEffect, useSyncExternalStore } from "react"
import { addSpending } from "@/lib/budget-utils"
import { fetchBudgetAndAllowanceSummary } from "@/lib/client/data"
import { createClient } from "@/lib/supabase"
import type { BudgetSummary, Category, Expense } from "@/lib/types"

// The months loaded in this tab, shared by the expense form and the edit view, so
// that what one has loaded the other shows at once. Keyed by household and month.
const cache = new Map<string, BudgetSummary[]>()
const listeners = new Set<() => void>()
// Counts the expenses added here: an answer asked for before one is out of date.
let added = 0

function store(key: string, rows: BudgetSummary[]) {
  cache.set(key, rows)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * The budget summary of every category in a month, so that picking one shows its
 * budget without a request. A month that was loaded before is shown at once and
 * loaded again behind it, whenever a dependency changes. Undefined until a month's
 * first answer.
 *
 * `addExpenses` counts expenses just saved, ahead of the next load.
 */
export function useMonthBudgets(
  householdId: string | undefined,
  month: string,
  initial: { month: string; rows: BudgetSummary[] } | null,
  ...reloadOn: unknown[]
) {
  const key = `${householdId}:${month}`
  const fromServer = initial?.month === month ? initial.rows : undefined
  const rows = useSyncExternalStore(
    subscribe,
    () => cache.get(key) ?? fromServer,
    () => fromServer
  )

  useEffect(() => {
    if (!householdId) return
    if (fromServer && !cache.has(key)) store(key, fromServer)
    let cancelled = false
    const addedBefore = added
    fetchBudgetAndAllowanceSummary(createClient(), householdId, month).then(({ data, error }) => {
      // A newer request is under way, or will be for the expense added since.
      if (cancelled || added !== addedBefore) return
      if (error) console.error("Error loading budgets:", error)
      if (data) store(key, [...data.budgets, ...data.allowances])
      // Keep what there is. With nothing, stop showing that it is loading.
      else if (!cache.has(key)) store(key, [])
    })
    return () => { cancelled = true }
  }, [householdId, month, ...reloadOn]) // eslint-disable-line react-hooks/exhaustive-deps

  const addExpenses = useCallback((expenses: Expense[], categories: Category[]) => {
    added++
    for (const expense of expenses) {
      const month = `${expense.expense_date.slice(0, 7)}-01`
      const key = `${expense.household_id}:${month}`
      const rows = cache.get(key)
      if (rows) store(key, addSpending(rows, expense, month, categories))
    }
  }, [])

  return { budgets: rows, addExpenses }
}
