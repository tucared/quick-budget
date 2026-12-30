import type { BudgetSummary, Category } from "@/lib/types"

/**
 * Partition budget_summary rows into budgets vs allowances by the
 * `exclude_from_budget_total` flag (allowances are excluded from the
 * household budget total). Shared by the server and client data fetchers so the
 * single budget_summary query can be split the same way in both places.
 */
export function partitionBudgetSummary(rows: BudgetSummary[]): {
  budgets: BudgetSummary[]
  allowances: BudgetSummary[]
} {
  const budgets: BudgetSummary[] = []
  const allowances: BudgetSummary[] = []
  for (const row of rows) {
    if (row.exclude_from_budget_total) allowances.push(row)
    else budgets.push(row)
  }
  return { budgets, allowances }
}

export const toCents = (amount: number | null | undefined) => Math.round(Number(amount ?? 0) * 100)

/**
 * The unallocated pool: monthly target minus the shared-category allocations.
 * Subtracted in cents, so the result equals the amount shown and typed: with
 * plain floats, allocating exactly the pool could be refused.
 */
export function unallocatedPool(
  targetAmount: number,
  budgets: Pick<BudgetSummary, "allocated_amount">[]
): number {
  const cents = budgets.reduce(
    (left, b) => left - toCents(b.allocated_amount),
    toCents(targetAmount)
  )
  return cents / 100
}

/**
 * Rows for the shared categories in a month where none has one: `budget_summary`
 * skips a category without allocation and expenses. With these, a target can be
 * divided from the page itself.
 */
export function emptySharedRows(categories: Category[], budgetMonth: string): BudgetSummary[] {
  return categories
    .filter((c) => c.is_active && !c.exclude_from_budget_total)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      id: null,
      household_id: c.household_id,
      budget_month: budgetMonth,
      category_id: c.id,
      category_name: c.name,
      category_icon: c.icon,
      exclude_from_budget_total: false,
      allocated_amount: 0,
      currency: "EUR", // as budget_summary does without an allocation
      spent_amount: 0,
      remaining_amount: 0,
      percent_spent: 0,
    }))
}

/**
 * A month's `budget_summary` rows with one more expense of that month, as the view
 * will answer. A category without allocation and expenses has no row yet.
 */
export function addSpending(
  rows: BudgetSummary[],
  expense: { category_id: string; converted_amount: number },
  month: string,
  categories: Category[]
): BudgetSummary[] {
  const category = categories.find((c) => c.id === expense.category_id)
  const known = rows.some((row) => row.category_id === expense.category_id)
  const all =
    known || !category
      ? rows
      : [
          ...rows,
          {
            id: null,
            household_id: category.household_id,
            budget_month: month,
            category_id: category.id,
            category_name: category.name,
            category_icon: category.icon,
            exclude_from_budget_total: category.exclude_from_budget_total,
            allocated_amount: 0,
            currency: "EUR", // as budget_summary does without an allocation
            spent_amount: 0,
            remaining_amount: 0,
            percent_spent: 0,
          },
        ]
  return all.map((row) => {
    if (row.category_id !== expense.category_id) return row
    const allocated = toCents(row.allocated_amount)
    const spent = toCents(row.spent_amount) + toCents(expense.converted_amount)
    return {
      ...row,
      spent_amount: spent / 100,
      remaining_amount: (allocated - spent) / 100,
      percent_spent: allocated > 0 ? (spent / allocated) * 100 : 0,
    }
  })
}

/**
 * A `budget_summary` row without what these expenses add to it, for the preview
 * of an expense being edited, which the row already counts.
 */
export function withoutSpending(
  row: BudgetSummary,
  expenses: { category_id: string; converted_amount: number; expense_date: string }[]
): BudgetSummary {
  const own = expenses
    .filter((e) => e.category_id === row.category_id && e.expense_date.slice(0, 7) === row.budget_month?.slice(0, 7))
    .reduce((sum, e) => sum + toCents(e.converted_amount), 0)
  return {
    ...row,
    spent_amount: (toCents(row.spent_amount) - own) / 100,
    remaining_amount: (toCents(row.remaining_amount) + own) / 100,
  }
}
