"use client"

import { useMemo, useState } from "react"
import { Plus } from "lucide-react"
import type { BudgetSummary, ExpenseWithDetails, Category } from "@/lib/types"
import { wholeExpense } from "@/lib/split-utils"
import { useExpenseDelete } from "@/lib/hooks/use-expense-delete"
import { Button } from "@/components/ui/button"
import { BurndownChart } from "@/components/burndown-chart"
import { ExpenseCard } from "@/components/expense-card"
import { ExpenseDays } from "@/components/expense-days"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { ViewHeader } from "@/components/view-header"
import { useCurrency } from "@/lib/contexts/user-context"

interface CategoryViewProps {
  budget: BudgetSummary
  budgetMonth: string
  /** All of the month. */
  allExpenses: ExpenseWithDetails[]
  categories: Category[]
  onBack: () => void
  /** Undefined when money can't move: in another month than the current one. */
  onAddFunds?: () => void
  onEditExpense: (id: string) => void
  /** Load the month again: an expense was deleted. */
  onDeleted: () => void
}

/** One category in one month: the same card, chart and expenses as elsewhere. */
export function CategoryView({ budget, budgetMonth, allExpenses, categories, onBack, onAddFunds, onEditExpense, onDeleted }: CategoryViewProps) {
  const { baseCurrency } = useCurrency()

  // IDs deleted here stay hidden until the parent's reload finishes. The hook hides a
  // row while its delete runs, and shows it again if that fails.
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())

  const {
    showingDeleteId,
    deletingIds,
    deleteError,
    handleCardClick,
    handleDelete,
  } = useExpenseDelete((ids) => {
    setDeletedIds((prev) => new Set([...prev, ...ids]))
    onDeleted()
  })

  const category = categories.find((c) => c.id === budget.category_id)
  const expenses = useMemo(
    () =>
      allExpenses
        .filter((e) => e.category_id === budget.category_id && !deletedIds.has(e.id))
        .sort((a, b) => b.expense_date.localeCompare(a.expense_date)),
    [budget.category_id, allExpenses, deletedIds],
  )

  // The category of the other half of a split, which this list doesn't show.
  const otherCategory = (expense: ExpenseWithDetails) => {
    if (!expense.split_group_id) return null
    const other = wholeExpense(expense.id, allExpenses)?.find((e) => e.id !== expense.id)
    return categories.find((c) => c.id === other?.category_id)
  }

  return (
    <>
      <ViewHeader title={<>{budget.category_icon} {budget.category_name}</>} onBack={onBack}>
        {onAddFunds && (
          <Button variant="outline" size="sm" className="shrink-0" onClick={onAddFunds}>
            <Plus className="h-4 w-4 mr-1" />
            Add funds
          </Button>
        )}
      </ViewHeader>

      <div className="space-y-6">
        <CategoryBudgetCard budget={budget} baseCurrency={baseCurrency} />

        <BurndownChart
          budgets={[budget]}
          budgetMonth={budgetMonth}
          expenses={allExpenses}
          planned={Number(budget.allocated_amount)}
        />

        <div>
          {deleteError && (
            <div className="mb-3 p-3 text-sm text-destructive bg-destructive/10 rounded-md">{deleteError}</div>
          )}
          {expenses.length === 0 && (
            <p className="text-sm text-center py-8 text-muted-foreground">No expenses in this category for this month</p>
          )}
          <ExpenseDays
            rows={expenses.map((expense) => ({
              key: expense.id,
              date: expense.expense_date,
              render: (day) => (
                <ExpenseCard
                  expense={expense}
                  category={category}
                  otherCategory={otherCategory(expense)}
                  day={day}
                  isShowingDelete={showingDeleteId === expense.id}
                  isDeleting={deletingIds.has(expense.id)}
                  syncedFrom={expense.syncedFrom}
                  onCardClick={handleCardClick}
                  onEdit={onEditExpense}
                  onDelete={(_id, e) => handleDelete(expense, e)}
                />
              ),
            }))}
          />
        </div>
      </div>
    </>
  )
}
