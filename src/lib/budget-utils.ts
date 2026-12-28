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
    (left, b) => left - Math.round(Number(b.allocated_amount) * 100),
    Math.round(targetAmount * 100)
  )
  return cents / 100
}

/**
 * Whether the month has a target after saving the budget editor, and the
 * save_budget arguments that make it so. Typing 0 over an amount removes the
 * target. A saved target of 0 stays: its whole amount was moved to an
 * allowance, and moving it back only works while the target exists. It is kept
 * by sending no amount, which leaves the target untouched: save_budget refuses 0.
 */
export function targetAfterSave(
  savedCents: number | null,
  typedCents: number
): { hasTarget: boolean; saveArgs: { p_target_amount?: number; p_clear_target: boolean } } {
  if (typedCents > 0) {
    return { hasTarget: true, saveArgs: { p_target_amount: typedCents / 100, p_clear_target: false } }
  }
  const hasTarget = savedCents === 0
  return { hasTarget, saveArgs: { p_clear_target: savedCents !== null && !hasTarget } }
}

/**
 * Rows for the shared categories in a month where none has one: `budget_summary`
 * skips a category without allocation and expenses. Without these, money moved
 * to an allowance would have no shared category to go back to.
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
