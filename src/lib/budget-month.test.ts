import { describe, it, expect } from "vitest"
import { budgetMonthOf, type BudgetMonthRows } from "@/lib/budget-month"
import type { BudgetSummary, Category, MonthlyBudgetTarget } from "@/lib/types"

const MONTH = "2026-06-01" // starts on a Monday
const TODAY = "2026-06-15"

const category = (id: string, isAllowance = false) =>
  ({ id, name: id, icon: "🛒", exclude_from_budget_total: isAllowance }) as Category
const row = (id: string, allocated: number, spent: number, isAllowance = false) =>
  ({
    category_id: id, category_name: id, category_icon: "🛒", exclude_from_budget_total: isAllowance,
    allocated_amount: allocated, spent_amount: spent,
  }) as BudgetSummary
const target = (amount: number) => ({ target_amount: amount }) as MonthlyBudgetTarget
const expense = (category_id: string, expense_date: string, converted_amount: number) => ({ category_id, expense_date, converted_amount })

const month = (from: Partial<BudgetMonthRows>, today = TODAY) =>
  budgetMonthOf(MONTH, today, {
    rows: [row("Groceries", 300.1, 100.2), row("Dining", 100.2, 50.1), row("Mine", 50, 20, true)],
    target: null,
    categories: [category("Groceries"), category("Dining"), category("Mine", true)],
    expenses: [],
    ...from,
  })

describe("totals", () => {
  it("counts the shared categories only, in exact cents", () => {
    expect(month({})).toMatchObject({ planned: 40030, spent: 15030, left: 25000, pool: null })
  })

  it("plans the target when there is one, and keeps the rest in the pool", () => {
    expect(month({ target: target(500) })).toMatchObject({ planned: 50000, left: 34970, pool: 9970 })
    expect(month({ target: target(400) }).pool).toBe(-30)
    expect(month({ target: target(0) })).toMatchObject({ planned: 0, pool: -40030 })
  })
})

describe("categories", () => {
  const names = (list: { id: string }[]) => list.map((c) => c.id)

  it("come in the household's order, and those deactivated since come last by name", () => {
    const { shared, allowances } = month({
      rows: [row("Old B", 0, 5), row("Old A", 0, 5), row("Mine", 50, 0, true), row("Dining", 1, 0), row("Groceries", 1, 0)],
    })
    expect(names(shared)).toEqual(["Groceries", "Dining", "Old A", "Old B"])
    expect(names(allowances)).toEqual(["Mine"])
  })

  it("lists the shared ones empty when all the money of a target went to an allowance, so it can come back", () => {
    const onlyMine = [row("Mine", 150, 0, true)]
    expect(names(month({ rows: onlyMine, target: target(0) }).shared)).toEqual(["Groceries", "Dining"])
    expect(names(month({ rows: onlyMine }).shared)).toEqual([])
  })
})

describe("trend", () => {
  const expenses = [
    expense("Dining", "2026-06-03", 10.1),
    expense("Groceries", "2026-06-03", 20.2),
    expense("Mine", "2026-06-04", 99),
    expense("Groceries", "2026-06-10", -5),
    expense("Groceries", "2026-06-20", 40), // entered ahead
    expense("Groceries", "2026-07-03", 99),
  ]

  it("steps on each day something shared was spent, up to today", () => {
    const { trend } = month({ expenses, target: target(100) })
    expect(trend.steps).toEqual([{ day: 3, left: 6970 }, { day: 10, left: 7470 }])
    expect(trend).toMatchObject({ days: 30, until: 15 })
  })

  it("shows a past month whole, and nothing of a future one", () => {
    expect(month({ expenses }, "2026-07-01").trend).toMatchObject({ until: 30, steps: { length: 3 } })
    expect(month({ expenses }, "2026-05-31").trend).toMatchObject({ until: 0, steps: [] })
  })

  it("knows the weekends, also one cut in two by the month", () => {
    expect(month({}).trend.weekends[0]).toEqual({ from: 6, to: 7 })
    const of = (first: string) =>
      budgetMonthOf(first, TODAY, { rows: [], target: null, categories: [], expenses: [] }).trend.weekends
    expect(of("2026-02-01")[0]).toEqual({ from: 1, to: 1 }) // a Sunday
    expect(of("2026-02-01").at(-1)).toEqual({ from: 28, to: 28 }) // a Saturday, the last day
  })
})
