"use client"

import { useCallback, useMemo, useOptimistic, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Pencil } from "lucide-react"
import type { BudgetSummary, Category, ExpenseWithDetails, MonthlyBudgetTarget } from "@/lib/types"
import { BudgetSummaryCard } from "@/components/budget-summary-card"
import { BurndownChart } from "@/components/burndown-chart"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { MonthNavigator } from "@/components/month-navigator"
import { EditBudgetView } from "@/components/edit-budget-view"
import { EditExpenseView } from "@/components/edit-expense-view"
import { AddFundsView } from "@/components/add-funds-view"
import { CategoryView } from "@/components/category-view"
import { Button } from "@/components/ui/button"
import { useBudgetMonth } from "@/lib/hooks/use-budget-month"
import { usePageView } from "@/lib/hooks/use-page-view"
import { useToday } from "@/lib/contexts/today-context"
import { useCurrency, useUser } from "@/lib/contexts/user-context"
import { monthPrefix } from "@/lib/date-utils"
import { orderBudgets } from "@/lib/category-order"
import { emptySharedRows, unallocatedPool } from "@/lib/budget-utils"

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
  const { user } = useUser()
  const { baseCurrency } = useCurrency()
  const { view, open, back } = usePageView()
  const { month, stale, reloadNow, onSaving, onSaved, onOpeningAnother } = useBudgetMonth(householdId, budgetMonth, {
    budgets: initialBudgets,
    allowances: initialAllowances,
    target: initialTarget,
    template: {
      targetAmount: templateTargetAmount,
      categories: categories.filter((c) => !c.exclude_from_budget_total),
    },
    expenses: initialExpenses,
  })
  const { target, template, expenses, error } = month
  const budgets = useMemo(() => orderBudgets(month.budgets, user?.id), [month.budgets, user?.id])
  const allowances = useMemo(() => orderBudgets(month.allowances, user?.id), [month.allowances, user?.id])

  // The month's name changes at the tap, before its amounts are here. Until then the
  // old ones are dimmed, and can't be tapped.
  const router = useRouter()
  const [isLoadingMonth, startLoadingMonth] = useTransition()
  const [shownMonth, setShownMonth] = useOptimistic(budgetMonth)
  function goToMonth(other: string) {
    onOpeningAnother()
    startLoadingMonth(() => {
      setShownMonth(other)
      // Always explicit: without it the server picks the month, and it doesn't always
      // know the device's time zone.
      router.push(`/budget?month=${monthPrefix(other)}`)
    })
  }

  const isCurrentMonth = monthPrefix(useToday()) === monthPrefix(budgetMonth)

  // Money can only be moved in the current month, so only that needs empty rows.
  const categoryRows =
    isCurrentMonth && target && budgets.length === 0 ? emptySharedRows(categories, budgetMonth) : budgets
  const allRows = [...categoryRows, ...allowances]
  // Undefined on the month itself, and for a category that is no longer in it.
  const viewed = allRows.find((b) => b.category_id === view?.id)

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
        onSaving={onSaving}
        onSaved={onSaved}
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
        onSaving={onSaving}
        onSaved={onSaved}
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
