"use client"

import { Fragment, useState, useCallback, useEffect } from "react"
import { createClient } from "@/lib/supabase"
import { startOfMonth, getDaysInMonth, format } from "date-fns"
import { Pencil } from "lucide-react"
import type { BudgetSummary, Expense, Category, MonthlyBudgetTarget } from "@/lib/types"
import {
  fetchBudgetAndAllowanceSummary,
  fetchMonthlyBudgetTarget,
  fetchMonthlyExpenses,
} from "@/lib/client/data"
import { BudgetSummaryCard } from "@/components/budget-summary-card"
import dynamic from "next/dynamic"

const BudgetBurndownChartClient = dynamic(
  () => import("@/components/budget-burndown-chart-client").then((mod) => mod.BudgetBurndownChartClient),
  { ssr: false }
)
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { MonthNavigator } from "@/components/month-navigator"
import { BudgetEditDialog } from "@/components/budget-edit-dialog"
import { RebalanceDialog } from "@/components/rebalance-dialog"
import { CategoryExpenseDialog } from "@/components/category-expense-dialog"
import { Button } from "@/components/ui/button"
import { useExpenseSubscription } from "@/lib/hooks/use-expense-subscription"
import { useBudgetAllocationSubscription } from "@/lib/hooks/use-budget-allocation-subscription"
import { useCurrency } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import { emptySharedRows, unallocatedPool } from "@/lib/budget-utils"

// Server amounts that were on screen before. On Back and Forward, Next shows the
// page it kept, with these same arrays, and asks the server nothing.
const shownBefore = new WeakSet<BudgetSummary[]>()

// All the page holds about one month, in one object: an update that comes late can
// check there whether it still applies.
interface MonthState {
  budgetMonth: string
  /** The server's array these amounts started from. */
  initialBudgets: BudgetSummary[]
  budgets: BudgetSummary[]
  allowances: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  expenses: Expense[]
  /** Newer amounts are due: Next kept these, or a reload was asked for. */
  stale: boolean
  /** The reload asked for last: only its answer counts. */
  newestReload: symbol | null
  error: string
  editor: "closed" | "waiting" | "open"
  rebalanceOpen: boolean
  rebalanceDestId: string | null
  selectedCategoryId: string | null
  categoryExpenseDialogOpen: boolean
}

const UNTOUCHED = {
  newestReload: null,
  error: "",
  editor: "closed",
  rebalanceOpen: false,
  rebalanceDestId: null,
  selectedCategoryId: null,
  categoryExpenseDialogOpen: false,
} as const

interface BudgetPageContentProps {
  initialBudgets: BudgetSummary[]
  initialAllowances: BudgetSummary[]
  initialTarget: MonthlyBudgetTarget | null
  initialExpenses: Expense[]
  categories: Category[]
  householdId: string
  budgetMonth: string
  /** expense id → tricount title for rows mirrored by sync (read-only in the drill-down). */
  syncedExpenseTitles?: Record<string, string>
}

export function BudgetPageContent({
  initialBudgets,
  initialAllowances,
  initialTarget,
  initialExpenses,
  categories,
  householdId,
  budgetMonth,
  syncedExpenseTitles,
}: BudgetPageContentProps) {
  const { baseCurrency } = useCurrency()
  const kept = shownBefore.has(initialBudgets)
  const fromServer = {
    budgetMonth,
    initialBudgets,
    budgets: initialBudgets,
    allowances: initialAllowances,
    target: initialTarget,
    expenses: initialExpenses,
    stale: kept,
  }
  const [state, setState] = useState<MonthState>({ ...fromServer, ...UNTOUCHED })

  // Other amounts than the ones held: another month, a refresh, or a page Next kept.
  // Take them while rendering, not in an effect: those run after the new month is on
  // screen, and after the budget editor's own, which would copy the old month's
  // amounts and save them under the new one.
  if (state.budgetMonth !== budgetMonth) setState({ ...fromServer, ...UNTOUCHED })
  else if (state.initialBudgets !== initialBudgets) {
    // Still stale after a refresh during a reload: that one can be the newer.
    setState({ ...state, ...fromServer, stale: state.stale || kept })
  }

  const { budgets, allowances, target, expenses, stale, error, editor } = state

  const update = useCallback((change: Partial<MonthState>) => {
    setState((now) => (now.budgetMonth === budgetMonth ? { ...now, ...change } : now))
  }, [budgetMonth])

  const isCurrentMonth =
    format(startOfMonth(new Date()), "yyyy-MM-dd") === budgetMonth

  // Money can only be moved in the current month, so only that needs empty rows.
  const categoryRows =
    isCurrentMonth && target && budgets.length === 0 ? emptySharedRows(categories, budgetMonth) : budgets
  const selectedBudget = state.selectedCategoryId
    ? ([...categoryRows, ...allowances].find((b) => b.category_id === state.selectedCategoryId) ?? null)
    : null

  // One reload for everything, so that the newest answer is always complete.
  function reload() {
    const id = Symbol()
    update({ newestReload: id, stale: true, error: "" })
    const supabase = createClient()
    Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, budgetMonth),
      fetchMonthlyBudgetTarget(supabase, householdId, budgetMonth),
      fetchMonthlyExpenses(supabase, householdId, budgetMonth),
    ]).then(([summary, newTarget, newExpenses]) => {
      const answer: Partial<MonthState> = summary.data && newExpenses.data && !newTarget.error
        ? { ...summary.data, target: newTarget.data, expenses: newExpenses.data, stale: false }
        : { error: getErrorMessage(summary.error ?? newTarget.error ?? newExpenses.error) }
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
    shownBefore.add(initialBudgets)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only marks the reload as asked for, the amounts come later
    if (kept) reload()
  }, [initialBudgets]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleCategoryClick = useCallback((budget: BudgetSummary) => {
    update({ selectedCategoryId: budget.category_id, categoryExpenseDialogOpen: true })
  }, [update])

  const handleAddFunds = useCallback((e: React.MouseEvent, budget: BudgetSummary) => {
    e.stopPropagation()
    update({ rebalanceDestId: budget.category_id, rebalanceOpen: true })
  }, [update])

  const isEmpty = budgets.length === 0 && !target
  const waiting = editor === "waiting"

  // Unallocated pool: target − sum of regular (non-allowance) allocations.
  const targetSummary = target
    ? { amount: Number(target.target_amount), unallocated: unallocatedPool(Number(target.target_amount), budgets) }
    : undefined

  return (
    <>
      {/* Header with month nav and action buttons */}
      <div className="flex items-center justify-between gap-1 sm:gap-2 mb-6">
        <MonthNavigator budgetMonth={budgetMonth} />
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={openEditor}
            disabled={waiting}
            aria-label={waiting ? "Loading…" : isEmpty ? "Set Budget" : "Edit Budget"}
          >
            <Pencil className="h-4 w-4 mr-1" />
            {waiting ? "Loading…" : isEmpty ? "Set" : "Edit"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-3 text-sm text-destructive bg-destructive/10 rounded-md">
          {error}
        </div>
      )}

      {isEmpty ? (
        <div className="text-center py-8 text-muted-foreground">
          <p className="text-lg font-medium mb-2">No budget set for this month</p>
          <p className="text-sm mb-4">
            Set up your budget allocations to start tracking spending.
          </p>
          <Button onClick={openEditor} disabled={waiting}>{waiting ? "Loading…" : "Set Budget"}</Button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Total Budget Summary */}
          <BudgetSummaryCard
            budgets={budgets}
            target={targetSummary}
            dayOfMonth={isCurrentMonth ? new Date().getDate() : undefined}
            daysInMonth={isCurrentMonth ? getDaysInMonth(new Date()) : undefined}
            baseCurrency={baseCurrency}
          />

          {/* Burndown Chart */}
          <BudgetBurndownChartClient
            budgets={budgets}
            currentMonth={budgetMonth}
            initialExpenses={expenses}
            target={targetSummary}
          />

          {/* Category Budgets */}
          <div>
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Categories</h3>
            <div className="space-y-2">
              {categoryRows.map((budget) => (
                <CategoryBudgetCard
                  key={budget.category_id}
                  budget={budget}
                  showHeader
                  isCurrentMonth={isCurrentMonth}
                  dayOfMonth={isCurrentMonth ? new Date().getDate() : undefined}
                  daysInMonth={isCurrentMonth ? getDaysInMonth(new Date()) : undefined}
                  onClick={handleCategoryClick}
                  onAddFunds={handleAddFunds}
                  baseCurrency={baseCurrency}
                />
              ))}
            </div>
          </div>

          {/* Allowances */}
          {allowances.length > 0 && (
            <div>
              <h3 className="text-xs font-medium text-muted-foreground mb-2">Allowances</h3>
              <div className="space-y-2">
                {allowances.map((allowance) => (
                  <CategoryBudgetCard
                    key={allowance.id}
                    budget={allowance}
                    showHeader
                    copySpent
                    isCurrentMonth={isCurrentMonth}
                    dayOfMonth={isCurrentMonth ? new Date().getDate() : undefined}
                    daysInMonth={isCurrentMonth ? getDaysInMonth(new Date()) : undefined}
                    onClick={handleCategoryClick}
                    onAddFunds={handleAddFunds}
                    baseCurrency={baseCurrency}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* The key drops what the dialogs hold (step, picked category, expense being edited) with the month. */}
      <Fragment key={budgetMonth}>
        {/* Edit Budget Dialog */}
        <BudgetEditDialog
          open={editor === "open"}
          onOpenChange={(open) => update({ editor: open ? "open" : "closed" })}
          onSuccess={reload}
          categories={categories}
          householdId={householdId}
          budgetMonth={budgetMonth}
          initialAllocations={[...budgets, ...allowances]}
          initialTarget={target}
        />

        {/* Rebalance Dialog */}
        <RebalanceDialog
          open={state.rebalanceOpen}
          onOpenChange={(open) => update(open ? { rebalanceOpen: true } : { rebalanceOpen: false, rebalanceDestId: null })}
          onSuccess={reload}
          budgets={[...categoryRows, ...allowances]}
          householdId={householdId}
          budgetMonth={budgetMonth}
          initialDestId={state.rebalanceDestId}
          target={targetSummary}
        />

        {/* Category Expense Detail Dialog */}
        <CategoryExpenseDialog
          open={state.categoryExpenseDialogOpen}
          onOpenChange={(open) => update({ categoryExpenseDialogOpen: open })}
          budget={selectedBudget}
          budgetMonth={budgetMonth}
          allExpenses={expenses}
          categories={categories}
          syncedExpenseTitles={syncedExpenseTitles}
        />
      </Fragment>
    </>
  )
}

