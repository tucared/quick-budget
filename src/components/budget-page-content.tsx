"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { BudgetEditor } from "@/components/budget-editor"
import { CategoryRow } from "@/components/category-row"
import { CategorySheet } from "@/components/category-sheet"
import { MonthNavigator } from "@/components/month-navigator"
import { TrendChart } from "@/components/trend-chart"
import { BigNumber } from "@/components/ui/big-number"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { budgetMonthOf, categoryBudgetOf, emptyCategoryRow } from "@/lib/budget-month"
import { fetchBudgetRows, fetchMonthlyBudgetTarget, fetchMonthlyExpenses } from "@/lib/client/data"
import { useToday } from "@/lib/contexts/today-context"
import { monthPrefix } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { useBudgetAllocationSubscription } from "@/lib/hooks/use-budget-allocation-subscription"
import { useExpenseSubscription } from "@/lib/hooks/use-expense-subscription"
import { useKeptPage } from "@/lib/hooks/use-kept-page"
import { formatLeft, formatSpent } from "@/lib/money"
import { createClient } from "@/lib/supabase"
import type { BudgetSummary, Category, ExpenseWithDetails, MonthlyBudgetTarget } from "@/lib/types"

// All the page holds about one month, in one object: an update that comes late can
// check there whether it still applies.
interface MonthState {
  budgetMonth: string
  /** The server's array these amounts started from. */
  initialRows: BudgetSummary[]
  rows: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  expenses: ExpenseWithDetails[]
  /** Newer amounts are due: Next kept these, or a reload was asked for. */
  stale: boolean
  /** The reload asked for last: only its answer counts. */
  newestReload: symbol | null
  error: string
  editor: "closed" | "waiting" | "open"
  openCategoryId: string | null
}

const UNTOUCHED = { newestReload: null, error: "", editor: "closed", openCategoryId: null } as const

interface BudgetPageContentProps {
  initialRows: BudgetSummary[]
  initialTarget: MonthlyBudgetTarget | null
  initialExpenses: ExpenseWithDetails[]
  categories: Category[]
  householdId: string
  budgetMonth: string
}

export function BudgetPageContent({
  initialRows,
  initialTarget,
  initialExpenses,
  categories,
  householdId,
  budgetMonth,
}: BudgetPageContentProps) {
  const today = useToday()
  const kept = useKeptPage(initialRows)
  const fromServer = {
    budgetMonth,
    initialRows,
    rows: initialRows,
    target: initialTarget,
    expenses: initialExpenses,
    stale: kept,
  }
  const [state, setState] = useState<MonthState>({ ...fromServer, ...UNTOUCHED })

  // Other amounts than the ones held: another month, a refresh, or a page Next kept.
  // Take them while rendering, not in an effect: those run after the new month is on
  // screen, and the budget editor would copy the old month's amounts and save them
  // under the new one.
  if (state.budgetMonth !== budgetMonth) setState({ ...fromServer, ...UNTOUCHED })
  else if (state.initialRows !== initialRows) {
    // Still stale after a refresh during a reload: that one can be the newer.
    setState({ ...state, ...fromServer, stale: state.stale || kept })
  }

  const { rows, target, expenses, stale, error, editor } = state
  const month = useMemo(
    () => budgetMonthOf(budgetMonth, today, { rows, target, categories, expenses }),
    [budgetMonth, today, rows, target, categories, expenses]
  )

  const update = useCallback((change: Partial<MonthState>) => {
    setState((now) => (now.budgetMonth === budgetMonth ? { ...now, ...change } : now))
  }, [budgetMonth])

  // One reload for everything, so that the newest answer is always complete.
  function reload() {
    const id = Symbol()
    update({ newestReload: id, stale: true, error: "" })
    const supabase = createClient()
    Promise.all([
      fetchBudgetRows(supabase, householdId, budgetMonth),
      fetchMonthlyBudgetTarget(supabase, householdId, budgetMonth),
      fetchMonthlyExpenses(supabase, householdId, budgetMonth),
    ]).then(([newRows, newTarget, newExpenses]) => {
      const answer: Partial<MonthState> = newRows.data && newExpenses.data && !newTarget.error
        ? { rows: newRows.data, target: newTarget.data, expenses: newExpenses.data, stale: false }
        : { error: getErrorMessage(newRows.error ?? newTarget.error ?? newExpenses.error) }
      setState((now) => {
        if (now.newestReload !== id) return now
        const editor = now.editor !== "waiting" ? now.editor : answer.error ? "closed" : "open"
        return { ...now, ...answer, editor }
      })
    })
  }

  useExpenseSubscription(reload, true)
  useBudgetAllocationSubscription(reload, true)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only marks the reload as asked for, the amounts come later
    if (kept) reload()
  }, [initialRows]) // eslint-disable-line react-hooks/exhaustive-deps

  // The editor copies the amounts and its Save writes them all, so it waits for the
  // newer ones. If their reload failed, opening the editor asks again.
  function openEditor() {
    if (stale && error) reload()
    // Decided on the newest state: an answer can be in that isn't on screen yet.
    setState((now) => {
      if (now.budgetMonth !== budgetMonth) return now
      return { ...now, editor: now.stale ? (now.error ? now.editor : "waiting") : "open" }
    })
  }

  const isEmpty = rows.every((row) => row.exclude_from_budget_total) && !target
  const editLabel = (label: string) => (editor === "waiting" ? "Loading…" : label)
  // A category with nothing left to show, such as after its only expense moved away,
  // stays open until the person closes it: an edit in it can still have a notice.
  const emptied = categories.find((c) => c.id === state.openCategoryId)
  const openCategory =
    [...month.shared, ...month.allowances].find((c) => c.id === state.openCategoryId) ??
    (emptied && categoryBudgetOf(emptyCategoryRow(emptied), budgetMonth, today))
  const open = (id: string) => update({ openCategoryId: id })

  return (
    <>
      <MonthNavigator budgetMonth={budgetMonth}>
        {!isEmpty && (
          <Button
            variant="ghost"
            className="-mr-3 h-11 px-3 text-muted-foreground"
            onClick={openEditor}
            disabled={editor === "waiting"}
            aria-label={editLabel("Edit budget")}
          >
            {editLabel("Edit")}
          </Button>
        )}
      </MonthNavigator>

      <Notice>{error}</Notice>

      {isEmpty ? (
        <div className="space-y-4 py-8">
          <p>No budget for this month yet.</p>
          <Button className="w-full" onClick={openEditor} disabled={editor === "waiting"}>
            {editLabel("Set budget")}
          </Button>
        </div>
      ) : (
        <>
          <BigNumber
            main={{ label: "Left", text: formatLeft(month.left), amount: month.left }}
            // Above pace is for the chart to show, and the categories.
            tone={month.tone === "over" ? "over" : "neutral"}
            aside={[{ label: "Spent", text: formatSpent(month.spent), amount: month.spent }]}
          />
          <TrendChart month={month} />
          {month.shared.map((category) => (
            <CategoryRow key={category.id} category={category} onClick={() => open(category.id)} />
          ))}
        </>
      )}

      {/* The space says it: allowances are outside the total. */}
      {month.allowances.length > 0 && (
        <section aria-label="Allowances" className="mt-6">
          {month.allowances.map((category) => (
            <CategoryRow key={category.id} category={category} onClick={() => open(category.id)} />
          ))}
        </section>
      )}

      {editor === "open" && (
        <BudgetEditor
          householdId={householdId}
          budgetMonth={budgetMonth}
          categories={categories}
          rows={rows}
          target={target}
          onClose={() => update({ editor: "closed" })}
          onSaved={() => {
            update({ editor: "closed" })
            reload()
          }}
        />
      )}
      {openCategory && (
        <CategorySheet
          key={openCategory.id}
          category={openCategory}
          month={month}
          expenses={expenses}
          categories={categories}
          canAddMoney={monthPrefix(today) === monthPrefix(budgetMonth)}
          onClose={() => update({ openCategoryId: null })}
          onChanged={reload}
          onDeleted={(ids) => {
            // Gone at once: the reload takes a moment, or fails.
            setState((now) => ({ ...now, expenses: now.expenses.filter((expense) => !ids.includes(expense.id)) }))
            reload()
          }}
        />
      )}
    </>
  )
}
