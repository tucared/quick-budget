import { getDaysInMonth } from "date-fns"
import type { BudgetSummary, Category, Expense } from "@/lib/types"
import { parseLocalDate } from "@/lib/date-utils"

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

type BudgetStatus = "over" | "fully_used" | "critical" | "ahead" | "warning" | "on_track"

function getBudgetStatus(percentSpent: number, dayOfMonth?: number, daysInMonth?: number, remainingAmount?: number): BudgetStatus {
  if (remainingAmount != null && Math.abs(remainingAmount) < 0.005) return "fully_used"
  // The remaining amount also catches spending without an allocation, where
  // the percentage is 0.
  if (percentSpent >= 100 || (remainingAmount != null && remainingAmount < 0)) return "over"
  if (percentSpent >= 95) return "critical"
  if (dayOfMonth != null && daysInMonth != null) {
    const idealPercent = (dayOfMonth / daysInMonth) * 100
    if (percentSpent > idealPercent * 1.1) return "ahead"
  }
  if (percentSpent >= 75) return "warning"
  return "on_track"
}

const statusTextColors: Record<BudgetStatus, string> = {
  over: "text-[hsl(4,60%,44%)]",
  fully_used: "text-muted-foreground",
  critical: "text-[hsl(4,60%,44%)]",
  ahead: "text-[hsl(24,85%,42%)]",
  warning: "text-[hsl(24,85%,42%)]",
  on_track: "text-[hsl(160,40%,35%)]",
}

export function getBudgetStatusColor(percentSpent: number, dayOfMonth?: number, daysInMonth?: number, remainingAmount?: number): string {
  return statusTextColors[getBudgetStatus(percentSpent, dayOfMonth, daysInMonth, remainingAmount)]
}

const progressBarColors: Record<BudgetStatus, string> = {
  over: "bg-[hsl(4,60%,44%)]",
  fully_used: "bg-[hsl(30,5%,65%)]",
  critical: "bg-[hsl(4,60%,44%)]",
  ahead: "bg-[hsl(24,85%,42%)]",
  warning: "bg-[hsl(24,85%,42%)]",
  on_track: "bg-[hsl(160,40%,35%)]",
}

export function getBudgetProgressBarColor(percentSpent: number, dayOfMonth?: number, daysInMonth?: number, remainingAmount?: number): string {
  return progressBarColors[getBudgetStatus(percentSpent, dayOfMonth, daysInMonth, remainingAmount)]
}

const statusLabels: Record<BudgetStatus, string> = {
  over: "Overspent",
  fully_used: "Fully used",
  critical: "Nearly exhausted",
  ahead: "Above pace",
  warning: "Almost there",
  on_track: "On track",
}

export function getBudgetStatusLabel(percentSpent: number, dayOfMonth?: number, daysInMonth?: number, remainingAmount?: number): string {
  return statusLabels[getBudgetStatus(percentSpent, dayOfMonth, daysInMonth, remainingAmount)]
}

export interface BudgetStatusTheme {
  bg: string
  border: string
  text: string
  indicator: string
}

const statusThemes: Record<BudgetStatus, BudgetStatusTheme> = {
  over: { bg: "bg-[hsl(4,40%,96%)]", border: "border-[hsl(4,40%,80%)]", text: "text-[hsl(4,60%,44%)]", indicator: "bg-[hsl(4,60%,44%)]" },
  fully_used: { bg: "bg-secondary", border: "border-border", text: "text-muted-foreground", indicator: "bg-[hsl(30,5%,65%)]" },
  critical: { bg: "bg-[hsl(20,40%,95%)]", border: "border-[hsl(20,40%,80%)]", text: "text-[hsl(4,60%,44%)]", indicator: "bg-[hsl(4,60%,44%)]" },
  ahead: { bg: "bg-[hsl(36,40%,94%)]", border: "border-[hsl(36,30%,78%)]", text: "text-[hsl(24,85%,42%)]", indicator: "bg-[hsl(24,85%,42%)]" },
  warning: { bg: "bg-[hsl(36,40%,94%)]", border: "border-[hsl(36,30%,78%)]", text: "text-[hsl(24,85%,42%)]", indicator: "bg-[hsl(24,85%,42%)]" },
  on_track: { bg: "bg-[hsl(160,25%,95%)]", border: "border-[hsl(160,20%,80%)]", text: "text-[hsl(160,40%,35%)]", indicator: "bg-[hsl(160,40%,35%)]" },
}

export function getBudgetStatusTheme(percentSpent: number, dayOfMonth?: number, daysInMonth?: number, remainingAmount?: number): BudgetStatusTheme {
  return statusThemes[getBudgetStatus(percentSpent, dayOfMonth, daysInMonth, remainingAmount)]
}

export interface DailySpendingPoint {
  dateKey: string
  total: number
}

export function computeDailySpending(expenses: Expense[], budgetMonth: string): DailySpendingPoint[] {
  const monthStart = parseLocalDate(budgetMonth)
  const daysInMonth = getDaysInMonth(monthStart)
  const monthPrefix = budgetMonth.slice(0, 7)

  const totals = new Map<string, number>()
  for (const exp of expenses) {
    if (!exp.expense_date.startsWith(monthPrefix)) continue
    totals.set(exp.expense_date, (totals.get(exp.expense_date) ?? 0) + exp.converted_amount)
  }

  const points: DailySpendingPoint[] = []
  const year = monthStart.getFullYear()
  const month = String(monthStart.getMonth() + 1).padStart(2, "0")
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, "0")
    const dateKey = `${year}-${month}-${dd}`
    points.push({
      dateKey,
      total: totals.get(dateKey) ?? 0,
    })
  }
  return points
}

