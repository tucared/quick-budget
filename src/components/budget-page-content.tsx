"use client"

import { useState, useCallback, useEffect, useOptimistic, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase"
import { Pencil } from "lucide-react"
import type { BudgetSummary, Category, ExpenseWithDetails, MonthlyBudgetTarget } from "@/lib/types"
import {
  fetchBudgetAndAllowanceSummary,
  fetchBudgetTemplate,
  type BudgetTemplate,
  fetchMonthlyBudgetTarget,
  fetchMonthlyExpenses,
} from "@/lib/client/data"
import { BudgetSummaryCard } from "@/components/budget-summary-card"
import { BurndownChart } from "@/components/burndown-chart"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { MonthNavigator } from "@/components/month-navigator"
import { EditBudgetView } from "@/components/edit-budget-view"
import { EditExpenseView } from "@/components/edit-expense-view"
import { AddFundsView } from "@/components/add-funds-view"
import { CategoryView } from "@/components/category-view"
import { Button } from "@/components/ui/button"
import { useExpenseSubscription } from "@/lib/hooks/use-expense-subscription"
import { useBudgetAllocationSubscription } from "@/lib/hooks/use-budget-allocation-subscription"
import { usePageView } from "@/lib/hooks/use-page-view"
import { useKeptPage } from "@/lib/hooks/use-kept-page"
import { useReloadSoon } from "@/lib/hooks/use-reload-soon"
import { useToday } from "@/lib/contexts/today-context"
import { useCurrency } from "@/lib/contexts/user-context"
import { monthPrefix } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { emptySharedRows, unallocatedPool } from "@/lib/budget-utils"

// All the page holds about one month, in one object: an update that comes late can
// check there whether it still applies.
interface MonthState {
  budgetMonth: string
  /** The server's array these amounts started from. */
  initialBudgets: BudgetSummary[]
  budgets: BudgetSummary[]
  allowances: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  /** Not the month's, but loaded with it: the editor fills from it without a wait. */
  template: BudgetTemplate
  expenses: ExpenseWithDetails[]
  /** Newer amounts are due: Next kept these, or a reload was asked for. */
  stale: boolean
  /** The number of the newest reload asked for, or due. Only its answer is not stale. */
  askedReload: number
  /** The number of the reload whose answer is shown. An older one that comes later is ignored. */
  shownReload: number
  error: string
}

const UNTOUCHED = {
  askedReload: 0,
  shownReload: 0,
  error: "",
} as const

// Numbers the reloads, in the order they are asked for.
let lastReload = 0

interface BudgetPageContentProps {
  initialBudgets: BudgetSummary[]
  initialAllowances: BudgetSummary[]
  initialTarget: MonthlyBudgetTarget | null
  initialExpenses: ExpenseWithDetails[]
  categories: Category[]
  templateTargetAmount: number | null
  householdId: string
  budgetMonth: string
}

export function BudgetPageContent({
  initialBudgets,
  initialAllowances,
  initialTarget,
  initialExpenses,
  categories,
  templateTargetAmount,
  householdId,
  budgetMonth,
}: BudgetPageContentProps) {
  const { baseCurrency } = useCurrency()
  const { view, open, back } = usePageView()
  const kept = useKeptPage(initialBudgets)
  const fromServer = {
    budgetMonth,
    initialBudgets,
    budgets: initialBudgets,
    allowances: initialAllowances,
    target: initialTarget,
    template: {
      targetAmount: templateTargetAmount,
      categories: categories.filter((c) => !c.exclude_from_budget_total),
    },
    expenses: initialExpenses,
    stale: kept,
  }
  const [state, setState] = useState<MonthState>({ ...fromServer, ...UNTOUCHED })

  // Other amounts than the ones held: another month, a refresh, or a page Next kept.
  // Take them while rendering, not in an effect: those run after the new month is on
  // screen, and the budget editor would copy the old month's amounts and save them
  // under the new one.
  if (state.budgetMonth !== budgetMonth) setState({ ...fromServer, ...UNTOUCHED })
  else if (state.initialBudgets !== initialBudgets) {
    // Still stale after a refresh during a reload: that one can be the newer.
    setState({ ...state, ...fromServer, stale: state.stale || kept })
  }

  const { budgets, allowances, target, template, expenses, stale, error } = state

  const update = useCallback((change: Partial<MonthState>) => {
    setState((now) => (now.budgetMonth === budgetMonth ? { ...now, ...change } : now))
  }, [budgetMonth])

  // The month's name changes at the tap, before its amounts are here. Until then the
  // old ones are dimmed, and can't be tapped.
  const router = useRouter()
  const [isLoadingMonth, startLoadingMonth] = useTransition()
  const [shownMonth, setShownMonth] = useOptimistic(budgetMonth)
  function goToMonth(month: string) {
    startLoadingMonth(() => {
      setShownMonth(month)
      // Always explicit: without it the server picks the month, and it doesn't always
      // know the device's time zone.
      router.push(`/budget?month=${monthPrefix(month)}`)
    })
  }

  const isCurrentMonth = monthPrefix(useToday()) === monthPrefix(budgetMonth)

  // Money can only be moved in the current month, so only that needs empty rows.
  const categoryRows =
    isCurrentMonth && target && budgets.length === 0 ? emptySharedRows(categories, budgetMonth) : budgets
  const allRows = [...categoryRows, ...allowances]
  // Undefined on the month itself, and for a category that is no longer in it.
  const viewed = allRows.find((b) => b.category_id === view?.id)

  // One reload for everything, so that the newest answer is always complete.
  function reload() {
    const id = ++lastReload
    update({ askedReload: id, stale: true, error: "" })
    const supabase = createClient()
    Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, budgetMonth),
      fetchMonthlyBudgetTarget(supabase, householdId, budgetMonth),
      fetchMonthlyExpenses(supabase, budgetMonth),
      fetchBudgetTemplate(supabase, householdId),
    ]).then(([summary, newTarget, newExpenses, newTemplate]) => {
      const answer: Partial<MonthState> | null = summary.data && newExpenses.data && newTemplate.data && !newTarget.error
        ? { ...summary.data, target: newTarget.data, template: newTemplate.data, expenses: newExpenses.data, shownReload: id }
        : null
      setState((now) => {
        // The month was left, or loaded again by the server.
        if (now.budgetMonth !== budgetMonth || id > now.askedReload) return now
        const isNewest = id === now.askedReload
        // Shown also when a newer one is due: waiting for that would keep the old amounts longer.
        if (answer) return id > now.shownReload ? { ...now, ...answer, stale: !isNewest } : now
        const failed = summary.error ?? newTarget.error ?? newExpenses.error ?? newTemplate.error
        return isNewest ? { ...now, error: getErrorMessage(failed) } : now
      })
    })
  }

  const reloadSoon = useReloadSoon(reload)
  // Stale from now on, not only from the reload: the answer to an earlier one can
  // come in between, and the budget editor would copy its amounts.
  function handleBroadcast() {
    update({ askedReload: ++lastReload, stale: true })
    reloadSoon()
  }
  useExpenseSubscription(handleBroadcast, reloadSoon)
  useBudgetAllocationSubscription(handleBroadcast, reloadSoon)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only marks the reload as asked for, the amounts come later
    if (kept) reload()
  }, [initialBudgets]) // eslint-disable-line react-hooks/exhaustive-deps

  // The editor waits for the newest amounts. If their reload failed, opening it asks again.
  function openEditor() {
    if (stale && error) reload()
    open("edit-budget")
  }

  const handleCategoryClick = useCallback((budget: BudgetSummary) => {
    open("category", budget.category_id!)
  }, [open])

  const handleAddFunds = useCallback((e: React.MouseEvent, budget: BudgetSummary) => {
    e.stopPropagation()
    open("add-funds", budget.category_id!)
  }, [open])

  const isEmpty = budgets.length === 0 && !target

  // Unallocated pool: target − sum of regular (non-allowance) allocations.
  const targetSummary = target
    ? { amount: Number(target.target_amount), unallocated: unallocatedPool(Number(target.target_amount), budgets) }
    : undefined
  const planned = targetSummary?.amount ?? budgets.reduce((sum, b) => sum + Number(b.allocated_amount), 0)

  const errorBox = error && (
    <div className="mb-6 p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>
  )

  let opened: ReactNode = null
  if (view?.name === "expense") {
    opened = (
      <EditExpenseView
        key={view.id}
        expenseId={view.id}
        known={expenses}
        categories={categories}
        onBack={back}
        onSaved={reload}
        onDeleted={reload}
      />
    )
  } else if (view?.name === "edit-budget") {
    opened = (
      <EditBudgetView
        key={budgetMonth}
        stale={stale}
        failed={!!error}
        categories={categories}
        householdId={householdId}
        budgetMonth={budgetMonth}
        allocations={[...budgets, ...allowances]}
        target={target}
        template={template}
        onSaving={() => update({ stale: true })}
        onSaved={reload}
        onBack={back}
      />
    )
  } else if (viewed && view?.name === "add-funds" && isCurrentMonth) {
    opened = (
      <AddFundsView
        key={viewed.category_id}
        dest={viewed}
        month={{ budgets: categoryRows, unallocated: targetSummary?.unallocated ?? null }}
        householdId={householdId}
        budgetMonth={budgetMonth}
        stale={stale}
        failed={stale && !!error}
        onSaving={() => update({ stale: true })}
        onSaved={reload}
        onBack={back}
      />
    )
  } else if (viewed) {
    opened = (
      <CategoryView
        key={viewed.category_id}
        budget={viewed}
        budgetMonth={budgetMonth}
        allExpenses={expenses}
        categories={categories}
        onBack={back}
        onAddFunds={isCurrentMonth ? () => open("add-funds", viewed.category_id!) : undefined}
        onEditExpense={(id) => open("expense", id)}
      />
    )
  }

  if (opened) {
    return (
      <div className="max-w-2xl mx-auto">
        {errorBox}
        {opened}
      </div>
    )
  }

  return (
    <>
      {/* Header with month nav and action buttons */}
      <div className="flex items-center justify-between gap-1 sm:gap-2 mb-6">
        <MonthNavigator budgetMonth={shownMonth} onNavigate={goToMonth} />
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={openEditor}
            disabled={isLoadingMonth}
            aria-label={isEmpty ? "Set Budget" : "Edit Budget"}
          >
            <Pencil className="h-4 w-4 mr-1" />
            {isEmpty ? "Set" : "Edit"}
          </Button>
        </div>
      </div>

      <div inert={isLoadingMonth} className={`transition-opacity ${isLoadingMonth ? "opacity-50" : ""}`}>
        {errorBox}

        {isEmpty ? (
          <div className="text-center py-8 text-muted-foreground">
            <p className="text-lg font-medium mb-2">No budget set for this month</p>
            <p className="text-sm mb-4">
              Set up your budget allocations to start tracking spending.
            </p>
            <Button onClick={openEditor}>Set Budget</Button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Total Budget Summary */}
            <BudgetSummaryCard
              budgets={budgets}
              planned={planned}
              hasTarget={!!target}
              budgetMonth={budgetMonth}
              baseCurrency={baseCurrency}
            />

            {/* Burndown Chart */}
            <BurndownChart
              budgets={budgets}
              budgetMonth={budgetMonth}
              expenses={expenses}
              planned={planned}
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
                    onClick={handleCategoryClick}
                    onAddFunds={isCurrentMonth ? handleAddFunds : undefined}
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
                      onClick={handleCategoryClick}
                      onAddFunds={isCurrentMonth ? handleAddFunds : undefined}
                      baseCurrency={baseCurrency}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
