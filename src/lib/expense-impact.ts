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

/**
 * What saving a planned expense does to a category in its month. What an opened
 * expense already counts there is replaced, not counted twice.
 */
export function impactOn(
  category: Category,
  plan: ExpensePlan,
  month: { budgetMonth: string; today: string; rows: BudgetSummary[] },
  opened?: OpenedExpense,
): CategoryImpact {
  const row = month.rows.find((r) => r.category_id === category.id) ?? emptyCategoryRow(category)
  const before = categoryBudgetOf(row, month.budgetMonth, month.today)

  const added = plan.parts.filter((part) => part.categoryId === category.id).map((part) => part.converted)
  const replaced = (plan.parts.length > 0 ? (opened?.rows ?? []) : [])
    .filter(
      (stored) =>
        stored.category_id === category.id && monthPrefix(stored.expense_date) === monthPrefix(month.budgetMonth)
    )
    .map((stored) => toCents(stored.converted_amount))

  const spent = minus(sum([before.spent, ...added]), sum(replaced))
  return { before, after: withSpent(before, spent, month.budgetMonth, month.today) }
}
