import { getDaysInMonth } from "date-fns"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"
import { minus, sum, toCents, ZERO, type Cents } from "@/lib/money"
import { paceOf, type Pace } from "@/lib/pace"
import type { BudgetSummary, Category, Expense, MonthlyBudgetTarget } from "@/lib/types"

/** One category in one month, as every screen shows it. */
export interface CategoryBudget extends Pace {
  id: string
  name: string
  icon: string
  isAllowance: boolean
  allocated: Cents
  spent: Cents
}

/** A household's month. Allowances are outside its totals. */
export interface BudgetMonth extends Pace {
  budgetMonth: string
  /** The monthly target, or without one the sum of the shared allocations. */
  planned: Cents
  spent: Cents
  /** The unallocated pool: negative when the allocations exceed the target. Null without a target. */
  pool: Cents | null
  /** In the household's order, as are the allowances. */
  shared: CategoryBudget[]
  allowances: CategoryBudget[]
  trend: Trend
}

/** What was left of the plan through the month. */
export interface Trend {
  days: number
  /** By day of the month. One that starts or ends the month can be a single day. */
  weekends: { from: number; to: number }[]
  /** Each day that spending changed what was left, and what was left after it. */
  steps: { day: number; left: Cents }[]
  /** The last day that has happened: 0 in a future month. */
  until: number
}

export interface BudgetMonthRows {
  /** The month's budget_summary. */
  rows: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  /** The active categories, in the household's order. */
  categories: Category[]
  /** The month's, with those of the allowances. */
  expenses: Pick<Expense, "category_id" | "expense_date" | "converted_amount">[]
}

/** Turns what the database has about a month into what the screens show, all in cents. */
export function budgetMonthOf(budgetMonth: string, today: string, from: BudgetMonthRows): BudgetMonth {
  const { target, categories, expenses } = from
  const all = inHouseholdOrder(withMissingShared(from), categories).map((row) =>
    categoryBudgetOf(row, budgetMonth, today)
  )
  const shared = all.filter((c) => !c.isAllowance)

  const allocated = sum(shared.map((c) => c.allocated))
  const targetAmount = target && toCents(target.target_amount)
  const planned = targetAmount ?? allocated
  const spent = sum(shared.map((c) => c.spent))

  return {
    budgetMonth,
    planned,
    spent,
    pool: targetAmount === null ? null : minus(targetAmount, allocated),
    shared,
    allowances: all.filter((c) => c.isAllowance),
    trend: trendOf(budgetMonth, today, planned, expenses, new Set(shared.map((c) => c.id))),
    ...paceOf({ planned, spent, budgetMonth, today }),
  }
}

/** The columns of budget_summary that a category's budget is made of. */
type CategoryRow = Pick<
  BudgetSummary,
  "category_id" | "category_name" | "category_icon" | "exclude_from_budget_total" | "allocated_amount" | "spent_amount"
>

export function categoryBudgetOf(row: CategoryRow, budgetMonth: string, today: string): CategoryBudget {
  const allocated = toCents(row.allocated_amount)
  return withSpent(
    {
      id: row.category_id!,
      name: row.category_name ?? "",
      icon: row.category_icon ?? "",
      isAllowance: row.exclude_from_budget_total ?? false,
      allocated,
    },
    toCents(row.spent_amount),
    budgetMonth,
    today
  )
}

/** The same category with another amount spent, such as after saving an expense. */
export function withSpent(
  category: Omit<CategoryBudget, "spent" | keyof Pace>,
  spent: Cents,
  budgetMonth: string,
  today: string
): CategoryBudget {
  return { ...category, spent, ...paceOf({ planned: category.allocated, spent, budgetMonth, today }) }
}

/** A category without allocation or expenses: budget_summary has no row for it. */
export function emptyCategoryRow(category: Category): CategoryRow {
  return {
    category_id: category.id,
    category_name: category.name,
    category_icon: category.icon,
    exclude_from_budget_total: category.exclude_from_budget_total,
    allocated_amount: 0,
    spent_amount: 0,
  }
}

/**
 * With a target but no shared category that has a row, list them all, empty.
 * Without these, money moved to an allowance would have no shared category to go
 * back to.
 */
function withMissingShared({ rows, target, categories }: BudgetMonthRows): CategoryRow[] {
  if (!target || rows.some((row) => !row.exclude_from_budget_total)) return rows
  return [...categories.filter((c) => !c.exclude_from_budget_total).map(emptyCategoryRow), ...rows]
}

/** One that was deactivated since isn't among the categories: it comes last, by name. */
function inHouseholdOrder(rows: CategoryRow[], categories: Category[]): CategoryRow[] {
  const place = new Map(categories.map((c, i) => [c.id, i]))
  const placeOf = (row: CategoryRow) => place.get(row.category_id!) ?? categories.length
  return rows.toSorted(
    (a, b) => placeOf(a) - placeOf(b) || (a.category_name ?? "").localeCompare(b.category_name ?? "")
  )
}

function trendOf(
  budgetMonth: string,
  today: string,
  planned: Cents,
  expenses: BudgetMonthRows["expenses"],
  sharedIds: Set<string>
): Trend {
  const start = parseLocalDate(budgetMonth)
  const days = getDaysInMonth(start)
  const month = monthPrefix(budgetMonth)
  const thisMonth = monthPrefix(today)
  const until = month < thisMonth ? days : month > thisMonth ? 0 : Number(today.slice(8))

  const spentOn = new Map<number, Cents>()
  for (const expense of expenses) {
    if (!sharedIds.has(expense.category_id) || !expense.expense_date.startsWith(month)) continue
    const day = Number(expense.expense_date.slice(8))
    spentOn.set(day, sum([spentOn.get(day) ?? ZERO, toCents(expense.converted_amount)]))
  }

  const steps: Trend["steps"] = []
  let left = planned
  for (let day = 1; day <= until; day++) {
    const spent = spentOn.get(day)
    if (!spent) continue
    left = minus(left, spent)
    steps.push({ day, left })
  }

  const weekends: Trend["weekends"] = []
  for (let day = 1; day <= days; day++) {
    const weekday = (start.getDay() + day - 1) % 7
    if (weekday === 6) weekends.push({ from: day, to: Math.min(day + 1, days) })
    else if (weekday === 0 && day === 1) weekends.push({ from: 1, to: 1 })
  }

  return { days, weekends, steps, until }
}
