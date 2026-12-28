import { categoryBudgetOf, emptyCategoryRow, withSpent, type CategoryBudget } from "@/lib/budget-month"
import { monthPrefix } from "@/lib/date-utils"
import type { ExpensePlan, OpenedExpense } from "@/lib/expense-plan"
import { minus, sum, toCents } from "@/lib/money"
import type { BudgetSummary, Category } from "@/lib/types"

/** What saving does to one category. */
export interface CategoryImpact {
  before: CategoryBudget
  after: CategoryBudget
}

interface Month {
  budgetMonth: string
  today: string
  rows: BudgetSummary[]
  /** The active ones. One deactivated since is known only by its row. */
  categories: Category[]
}

/**
 * What saving a planned expense does to a category in its month. What an opened
 * expense already counts there is replaced, not counted twice. Null when nothing
 * is known about the category.
 */
export function impactOn(
  categoryId: string,
  plan: ExpensePlan,
  month: Month,
  opened?: OpenedExpense,
): CategoryImpact | null {
  const category = month.categories.find((c) => c.id === categoryId)
  const row = month.rows.find((r) => r.category_id === categoryId) ?? (category && emptyCategoryRow(category))
  if (!row) return null
  const before = categoryBudgetOf(row, month.budgetMonth, month.today)

  const added = plan.parts.filter((part) => part.categoryId === categoryId).map((part) => part.converted)
  const replaced = (plan.parts.length > 0 ? (opened?.rows ?? []) : [])
    .filter(
      (stored) =>
        stored.category_id === categoryId && monthPrefix(stored.expense_date) === monthPrefix(month.budgetMonth)
    )
    .map((stored) => toCents(stored.converted_amount))

  const spent = minus(sum([before.spent, ...added]), sum(replaced))
  return { before, after: withSpent(before, spent, month.budgetMonth, month.today) }
}
