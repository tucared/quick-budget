"use client"

import { useMemo, useState } from "react"
import { Plus } from "lucide-react"
import type { BudgetSummary, ExpenseWithDetails, Category } from "@/lib/types"
import { useExpenseDelete } from "@/lib/hooks/use-expense-delete"
import { Button } from "@/components/ui/button"
import { BurndownChart } from "@/components/burndown-chart"
import { ExpenseCard } from "@/components/expense-card"
import { ExpenseDay } from "@/components/expense-day"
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
  const days = useMemo(() => {
    const byDate = new Map<string, ExpenseWithDetails[]>()
    for (const expense of allExpenses) {
      if (expense.category_id !== budget.category_id || deletedIds.has(expense.id)) continue
      byDate.set(expense.expense_date, [...(byDate.get(expense.expense_date) ?? []), expense])
    }
    return [...byDate].sort(([a], [b]) => b.localeCompare(a))
  }, [budget.category_id, allExpenses, deletedIds])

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
          {days.length === 0 && (
            <p className="text-sm text-center py-8 text-muted-foreground">No expenses in this category for this month</p>
          )}
          {days.map(([date, expenses]) => (
            <ExpenseDay key={date} date={date}>
              {expenses.map((expense) => (
                <ExpenseCard
                  key={expense.id}
                  expense={expense}
                  category={category}
                  isShowingDelete={showingDeleteId === expense.id}
                  isDeleting={deletingIds.has(expense.id)}
                  showSplitBadge
                  importedFrom={expense.syncedFrom}
                  onCardClick={handleCardClick}
                  onEdit={onEditExpense}
                  onDelete={(_id, e) => handleDelete(expense, e)}
                />
              ))}
            </ExpenseDay>
          ))}
        </div>
      </div>
    </>
  )
}
