"use client"

import { useEffect, useReducer } from "react"
import { isStale, nextBudgetMonth, startBudgetMonth, type MonthAmounts, type MonthEvent } from "@/lib/budget-month"
import {
  fetchBudgetAndAllowanceSummary,
  fetchBudgetTemplate,
  fetchMonthlyBudgetTarget,
  fetchMonthlyExpenses,
} from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { useExpenseSubscription } from "@/lib/hooks/use-expense-subscription"
import { useHouseholdTopic } from "@/lib/hooks/use-household-topic"
import { useKeptPage } from "@/lib/hooks/use-kept-page"
import { useReloads } from "@/lib/hooks/use-reloads"
import { nextNumber } from "@/lib/load-order"
import { createClient } from "@/lib/supabase"

/**
 * The amounts of the month on screen, kept up to date: from what the server sent, and
 * loaded again after every change, here or elsewhere. nextBudgetMonth decides what
 * is shown.
 */
export function useBudgetMonth(householdId: string, budgetMonth: string, fromServer: MonthAmounts) {
  const kept = useKeptPage(fromServer.budgets)
  const [month, dispatch] = useReducer(nextBudgetMonth, null, () => startBudgetMonth(budgetMonth, fromServer, kept))
  const stale = isStale(month)

  // Other amounts than the ones held: another month, a refresh, or a page Next kept.
  // Take them while rendering, not in an effect: those run after the new month is on
  // screen, and the budget editor would copy the old month's amounts into the
  // new one.
  if (month.budgetMonth !== budgetMonth || month.startedFrom !== fromServer.budgets) {
    dispatch({ type: "fromServer", budgetMonth, amounts: fromServer, kept })
  }

  const tell = (event: MonthEvent) => dispatch({ ...event, budgetMonth })

  async function reload() {
    const number = nextNumber()
    tell({ type: "asked", number })
    const supabase = createClient()
    const [summary, target, expenses, template] = await Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, budgetMonth),
      fetchMonthlyBudgetTarget(supabase, householdId, budgetMonth),
      fetchMonthlyExpenses(supabase, budgetMonth),
      fetchBudgetTemplate(supabase, householdId),
    ])
    if (summary.data && expenses.data && template.data && !target.error) {
      const amounts = { ...summary.data, target: target.data, expenses: expenses.data, template: template.data }
      tell({ type: "answered", number, amounts })
    } else {
      const failed = summary.error ?? target.error ?? expenses.error ?? template.error
      tell({ type: "failed", number, error: getErrorMessage(failed) })
    }
  }

  // The amounts are old from the news on, not only from the reload: the budget editor
  // would copy them, or those of an earlier reload that answers in between.
  const { reloadNow, reloadSoon } = useReloads(reload, () => tell({ type: "news", number: nextNumber() }))
  useExpenseSubscription(reloadSoon, reloadSoon)
  useHouseholdTopic("budget_allocations", reloadSoon, reloadSoon)

  useEffect(() => {
    if (stale) reloadNow()
  }, [fromServer.budgets]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    month,
    /** Newer amounts are due: nothing may be saved from these. */
    stale,
    reloadNow,
    /** Call these two around an own save, also when it fails. */
    onSaving: () => tell({ type: "saving" }),
    onSaved: () => {
      tell({ type: "saved" })
      reloadNow()
    },
    /** Call it when the page asks the server for another month. */
    onOpeningAnother: () => tell({ type: "openingAnother" }),
  }
}
