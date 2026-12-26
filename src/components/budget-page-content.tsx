"use client"

import { Fragment, useState, useCallback, useLayoutEffect, useRef } from "react"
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
// page it kept, with these same arrays: nothing is asked from the server.
const shownBefore = new WeakSet<BudgetSummary[]>()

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
  const [budgets, setBudgets] = useState<BudgetSummary[]>(initialBudgets)
  const [allowances, setAllowances] = useState<BudgetSummary[]>(initialAllowances)
  const [target, setTarget] = useState<MonthlyBudgetTarget | null>(initialTarget)
  const [expenses, setExpenses] = useState<Expense[]>(initialExpenses)
  const [error, setError] = useState("")
  const [editOpen, setEditOpen] = useState(false)
  const [rebalanceOpen, setRebalanceOpen] = useState(false)
  const [rebalanceDestId, setRebalanceDestId] = useState<string | null>(null)
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const [categoryExpenseDialogOpen, setCategoryExpenseDialogOpen] = useState(false)

  // The server sent amounts again, for another month or after a refresh (its arrays
  // are new each time): take them all at once. While rendering, not in effects:
  // those run after the new month is on screen, and after the budget editor's own,
  // which would copy the old month's amounts and save them under the new one.
  const [serverData, setServerData] = useState({ budgetMonth, initialBudgets })
  if (serverData.budgetMonth !== budgetMonth || serverData.initialBudgets !== initialBudgets) {
    setServerData({ budgetMonth, initialBudgets })
    setBudgets(initialBudgets)
    setAllowances(initialAllowances)
    setTarget(initialTarget)
    setExpenses(initialExpenses)
    if (serverData.budgetMonth !== budgetMonth) {
      // What was typed or picked in a dialog was for the other month.
      setError("")
      setEditOpen(false)
      setRebalanceOpen(false)
      setRebalanceDestId(null)
      setCategoryExpenseDialogOpen(false)
    }
  }

  const isCurrentMonth =
    format(startOfMonth(new Date()), "yyyy-MM-dd") === budgetMonth

  // Money can only be moved in the current month, so only that needs empty rows.
  const categoryRows =
    isCurrentMonth && target && budgets.length === 0 ? emptySharedRows(categories, budgetMonth) : budgets
  const selectedBudget = selectedCategoryId
    ? ([...categoryRows, ...allowances].find((b) => b.category_id === selectedCategoryId) ?? null)
    : null

  // Stale-reload guard: an in-flight reload started before month navigation
  // must not overwrite the new month's data when it resolves late. A layout
  // effect: others run some time after the new month is on screen.
  const currentMonthRef = useRef(budgetMonth)
  useLayoutEffect(() => { currentMonthRef.current = budgetMonth }, [budgetMonth])

  // Set while the amounts on screen are ones Next kept: the reload to replace them.
  const keptReloadRef = useRef<Promise<boolean> | null>(null)

  // Answers whether the month's amounts are now up to date.
  function reloadData(): Promise<boolean> {
    const month = budgetMonth
    setError("")
    const supabase = createClient()
    return Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, month),
      fetchMonthlyBudgetTarget(supabase, householdId, month),
      fetchMonthlyExpenses(supabase, householdId, month),
    ]).then(([summaryResult, targetResult, expensesResult]) => {
      if (currentMonthRef.current !== month) return false
      if (summaryResult.error) setError(getErrorMessage(summaryResult.error))
      else if (summaryResult.data) {
        setBudgets(summaryResult.data.budgets)
        setAllowances(summaryResult.data.allowances)
      }
      if (targetResult.error) setError(getErrorMessage(targetResult.error))
      else setTarget(targetResult.data)
      if (expensesResult.error) setError(getErrorMessage(expensesResult.error))
      else if (expensesResult.data) setExpenses(expensesResult.data)
      if (summaryResult.error || targetResult.error || expensesResult.error) return false
      keptReloadRef.current = null
      return true
    })
  }

  // The kept amounts miss every change since, made here or by another member. A
  // layout effect, so that the editor can't open before it. (In `next dev`, Strict
  // Mode runs it twice on a full load: that reload is not in production.)
  useLayoutEffect(() => {
    const kept = shownBefore.has(initialBudgets)
    shownBefore.add(initialBudgets)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only clears an old error, the amounts come later
    keptReloadRef.current = kept ? reloadData() : null
  }, [initialBudgets]) // eslint-disable-line react-hooks/exhaustive-deps

  // The editor copies the amounts and its Save writes them all, so it waits for the
  // kept ones to be replaced. If that reload failed, opening the editor tries again.
  async function openEditor() {
    const reload = keptReloadRef.current
    if (reload) {
      let fresh = await reload
      if (!fresh && keptReloadRef.current === reload) fresh = await (keptReloadRef.current = reloadData())
      if (!fresh) return
    }
    setEditOpen(true)
  }

  function reloadExpenses() {
    const month = budgetMonth
    setError("")
    const supabase = createClient()
    Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, month),
      fetchMonthlyExpenses(supabase, householdId, month),
    ]).then(([summaryResult, expensesResult]) => {
      if (currentMonthRef.current !== month) return
      if (summaryResult.error) setError(getErrorMessage(summaryResult.error))
      else if (summaryResult.data) {
        setBudgets(summaryResult.data.budgets)
        setAllowances(summaryResult.data.allowances)
      }
      if (expensesResult.error) setError(getErrorMessage(expensesResult.error))
      else if (expensesResult.data) setExpenses(expensesResult.data)
    })
  }

  function reloadAllocations() {
    const month = budgetMonth
    setError("")
    const supabase = createClient()
    Promise.all([
      fetchBudgetAndAllowanceSummary(supabase, householdId, month),
      fetchMonthlyBudgetTarget(supabase, householdId, month),
    ]).then(([summaryResult, targetResult]) => {
      if (currentMonthRef.current !== month) return
      if (summaryResult.error) setError(getErrorMessage(summaryResult.error))
      else if (summaryResult.data) {
        setBudgets(summaryResult.data.budgets)
        setAllowances(summaryResult.data.allowances)
      }
      if (targetResult.error) setError(getErrorMessage(targetResult.error))
      else setTarget(targetResult.data)
    })
  }

  useExpenseSubscription(reloadExpenses, true)
  useBudgetAllocationSubscription(reloadAllocations, true)

  const handleCategoryClick = useCallback((budget: BudgetSummary) => {
    setSelectedCategoryId(budget.category_id)
    setCategoryExpenseDialogOpen(true)
  }, [])

  const handleAddFunds = useCallback((e: React.MouseEvent, budget: BudgetSummary) => {
    e.stopPropagation()
    setRebalanceDestId(budget.category_id)
    setRebalanceOpen(true)
  }, [])

  const isEmpty = budgets.length === 0 && !target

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
            aria-label={isEmpty ? "Set Budget" : "Edit Budget"}
          >
            <Pencil className="h-4 w-4 mr-1" />
            {isEmpty ? "Set" : "Edit"}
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
          <Button onClick={openEditor}>Set Budget</Button>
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
          open={editOpen}
          onOpenChange={setEditOpen}
          onSuccess={reloadData}
          categories={categories}
          householdId={householdId}
          budgetMonth={budgetMonth}
          initialAllocations={[...budgets, ...allowances]}
          initialTarget={target}
        />

        {/* Rebalance Dialog */}
        <RebalanceDialog
          open={rebalanceOpen}
          onOpenChange={(v) => { setRebalanceOpen(v); if (!v) setRebalanceDestId(null) }}
          onSuccess={reloadData}
          budgets={[...categoryRows, ...allowances]}
          householdId={householdId}
          budgetMonth={budgetMonth}
          initialDestId={rebalanceDestId}
          target={targetSummary}
        />

        {/* Category Expense Detail Dialog */}
        <CategoryExpenseDialog
          open={categoryExpenseDialogOpen}
          onOpenChange={setCategoryExpenseDialogOpen}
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

