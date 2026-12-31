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
import { useHouseholdTopic } from "@/lib/hooks/use-household-topic"
import { usePageView } from "@/lib/hooks/use-page-view"
import { useKeptPage } from "@/lib/hooks/use-kept-page"
import { useReloads } from "@/lib/hooks/use-reloads"
import { useToday } from "@/lib/contexts/today-context"
import { useCurrency } from "@/lib/contexts/user-context"
import { monthPrefix } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import {
  answered,
  askedFor,
  isNewest,
  isStale,
  nextNumber,
  openedAnother,
  openingAnother,
  refreshed,
  startOrder,
  type LoadOrder,
} from "@/lib/load-order"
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
  /** Which reload these amounts are from, and whether newer ones are due. */
  order: LoadOrder
  error: string
}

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
  }
  const [state, setState] = useState<MonthState>({ ...fromServer, order: startOrder(kept), error: "" })

  // Other amounts than the ones held: another month, a refresh, or a page Next kept.
  // Take them while rendering, not in an effect: those run after the new month is on
  // screen, and the budget editor would copy the old month's amounts and save them
  // under the new one.
  if (state.budgetMonth !== budgetMonth) {
    setState({ ...fromServer, order: openedAnother(state.order, kept), error: "" })
  } else if (state.initialBudgets !== initialBudgets) {
    setState({ ...state, ...fromServer, order: refreshed(state.order, kept) })
  }

  const { budgets, allowances, target, template, expenses, error } = state
  const stale = isStale(state.order)

  const updateOrder = (change: (order: LoadOrder) => LoadOrder) =>
    setState((now) => (now.budgetMonth === budgetMonth ? { ...now, order: change(now.order) } : now))

  // The month's name changes at the tap, before its amounts are here. Until then the
  // old ones are dimmed, and can't be tapped.
  const router = useRouter()
  const [isLoadingMonth, startLoadingMonth] = useTransition()
  const [shownMonth, setShownMonth] = useOptimistic(budgetMonth)
  function goToMonth(month: string) {
    updateOrder(openingAnother)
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
    const number = nextNumber()
    setState((now) =>
      now.budgetMonth === budgetMonth ? { ...now, order: askedFor(now.order, number), error: "" } : now
    )
    const supabase = createClient()
    Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, budgetMonth),
      fetchMonthlyBudgetTarget(supabase, householdId, budgetMonth),
      fetchMonthlyExpenses(supabase, budgetMonth),
      fetchBudgetTemplate(supabase, householdId),
    ]).then(([summary, newTarget, newExpenses, newTemplate]) => {
      const answer = summary.data && newExpenses.data && newTemplate.data && !newTarget.error
        ? { ...summary.data, target: newTarget.data, template: newTemplate.data, expenses: newExpenses.data }
        : null
      setState((now) => {
        if (now.budgetMonth !== budgetMonth) return now
        if (answer) {
          // Shown also when a newer one is due: waiting for that would keep the old amounts longer.
          const order = answered(now.order, number)
          return order ? { ...now, ...answer, order } : now
        }
        const failed = summary.error ?? newTarget.error ?? newExpenses.error ?? newTemplate.error
        return isNewest(now.order, number) ? { ...now, error: getErrorMessage(failed) } : now
      })
    })
  }

  // The amounts are old from the news on, not only from the reload: the budget editor
  // would copy them, or those of an earlier reload that answers in between.
  const { reloadNow, reloadSoon } = useReloads(reload, () => {
    // Not in the updater: that runs later, and a reload asked for meanwhile would be the older.
    const number = nextNumber()
    updateOrder((order) => askedFor(order, number))
  })
  useExpenseSubscription(reloadSoon, reloadSoon)
  useHouseholdTopic("budget_allocations", reloadSoon, reloadSoon)

  // Around an own save. Also after one that failed: some of it may have been saved.
  const handleSaving = () => updateOrder((order) => ({ ...order, saving: true }))
  function handleSaved() {
    updateOrder((order) => ({ ...order, saving: false }))
    reloadNow()
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only marks the reload as asked for, the amounts come later
    if (stale) reloadNow()
  }, [initialBudgets]) // eslint-disable-line react-hooks/exhaustive-deps

  // The editor waits for the newest amounts. If their reload failed, opening it asks again.
  function openEditor() {
    if (stale && error) reloadNow()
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
        onSaved={reloadNow}
        onDeleted={reloadNow}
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
        onSaving={handleSaving}
        onSaved={handleSaved}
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
        onSaving={handleSaving}
        onSaved={handleSaved}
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
        onDeleted={reloadNow}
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
          </div>
        )}

        {/* Allowances: outside the budget, so also in a month without one */}
        {allowances.length > 0 && (
          <div className="mt-6">
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Allowances</h3>
            <div className="space-y-2">
              {allowances.map((allowance) => (
                <CategoryBudgetCard
                  key={allowance.category_id}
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
    </>
  )
}
