import { describe, it, expect } from "vitest"
import {
  computeDailySpending,
  emptySharedRows,
  partitionBudgetSummary,
  targetAfterSave,
  unallocatedPool,
} from "@/lib/budget-utils"
import type { BudgetSummary, Category, Expense } from "@/lib/types"

function mkExpense(date: string, amount: number, overrides: Partial<Expense> = {}): Expense {
  return {
    id: `e-${date}-${amount}`,
    expense_date: date,
    amount,
    converted_amount: amount,
    currency: "EUR",
    converted_currency: "EUR",
    exchange_rate: 1,
    category_id: "cat-1",
    description: null,
    is_cash: false,
    household_id: "hh-1",
    logged_by_user_id: "u-1",
    split_group_id: null,
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    ...overrides,
  }
}

function mkBudgetRow(
  id: string,
  excludeFromBudgetTotal: boolean,
  overrides: Partial<BudgetSummary> = {}
): BudgetSummary {
  return {
    id,
    category_id: `cat-${id}`,
    category_name: `Category ${id}`,
    category_icon: "🛒",
    budget_month: "2026-05-01",
    household_id: "hh-1",
    currency: "EUR",
    allocated_amount: 100,
    spent_amount: 0,
    remaining_amount: 100,
    percent_spent: 0,
    exclude_from_budget_total: excludeFromBudgetTotal,
    ...overrides,
  }
}

describe("partitionBudgetSummary", () => {
  it("splits rows by exclude_from_budget_total", () => {
    const rows = [
      mkBudgetRow("a", false),
      mkBudgetRow("b", true),
      mkBudgetRow("c", false),
      mkBudgetRow("d", true),
    ]
    const { budgets, allowances } = partitionBudgetSummary(rows)
    expect(budgets.map((r) => r.id)).toEqual(["a", "c"])
    expect(allowances.map((r) => r.id)).toEqual(["b", "d"])
  })

  it("returns empty arrays for empty input", () => {
    expect(partitionBudgetSummary([])).toEqual({ budgets: [], allowances: [] })
  })
})

describe("unallocatedPool", () => {
  it("returns the exact cents, so the whole pool can be allocated", () => {
    const allocations = [0.1, 0.2, 100.7].map((allocated_amount) => ({ allocated_amount }))
    expect(309.52 - 0.1 - 0.2 - 100.7).not.toBe(208.52)
    expect(unallocatedPool(309.52, allocations)).toBe(208.52)
  })

  it("is negative when the allocations exceed the target", () => {
    expect(unallocatedPool(100, [{ allocated_amount: 150 }])).toBe(-50)
  })
})

describe("targetAfterSave", () => {
  it("keeps an untouched target of 0, without sending the 0 that save_budget refuses", () => {
    expect(targetAfterSave(0, 0)).toEqual({ hasTarget: true, saveArgs: { p_clear_target: false } })
  })

  it("removes a target when 0 is typed over it", () => {
    expect(targetAfterSave(10000, 0)).toEqual({ hasTarget: false, saveArgs: { p_clear_target: true } })
  })

  it("has nothing to remove in a month without a target", () => {
    expect(targetAfterSave(null, 0)).toEqual({ hasTarget: false, saveArgs: { p_clear_target: false } })
  })

  it("saves the amount that is typed", () => {
    for (const saved of [null, 0, 10000]) {
      expect(targetAfterSave(saved, 5050)).toEqual({
        hasTarget: true,
        saveArgs: { p_target_amount: 50.5, p_clear_target: false },
      })
    }
  })
})

describe("emptySharedRows", () => {
  it("lists active shared categories by name, with nothing allocated", () => {
    const category = (name: string, overrides: Partial<Category> = {}) =>
      ({ id: name, name, icon: "🛒", household_id: "hh-1", is_active: true, exclude_from_budget_total: false, ...overrides }) as Category
    const rows = emptySharedRows(
      [
        category("Groceries"),
        category("Dining"),
        category("Allowance", { exclude_from_budget_total: true }),
        category("Old", { is_active: false }),
      ],
      "2026-05-01"
    )
    expect(rows.map((r) => r.category_id)).toEqual(["Dining", "Groceries"])
    expect(rows[0]).toMatchObject({ budget_month: "2026-05-01", allocated_amount: 0, remaining_amount: 0 })
  })
})

describe("computeDailySpending", () => {
  it("returns one point per day of the month, zero-filled", () => {
    const points = computeDailySpending([], "2026-05-01")
    expect(points).toHaveLength(31)
    expect(points[0]).toEqual({ dateKey: "2026-05-01", total: 0 })
    expect(points[30]).toEqual({ dateKey: "2026-05-31", total: 0 })
  })

  it("handles February (28 days)", () => {
    const points = computeDailySpending([], "2026-02-01")
    expect(points).toHaveLength(28)
    expect(points[27].dateKey).toBe("2026-02-28")
  })

  it("handles February in a leap year (29 days)", () => {
    const points = computeDailySpending([], "2028-02-01")
    expect(points).toHaveLength(29)
    expect(points[28].dateKey).toBe("2028-02-29")
  })

  it("handles 30-day months (April)", () => {
    const points = computeDailySpending([], "2026-04-01")
    expect(points).toHaveLength(30)
    expect(points[29].dateKey).toBe("2026-04-30")
  })

  it("sums converted_amount per day", () => {
    const expenses = [
      mkExpense("2026-05-03", 10),
      mkExpense("2026-05-03", 25.5),
      mkExpense("2026-05-15", 7),
    ]
    const points = computeDailySpending(expenses, "2026-05-01")
    expect(points.find((p) => p.dateKey === "2026-05-03")?.total).toBe(35.5)
    expect(points.find((p) => p.dateKey === "2026-05-15")?.total).toBe(7)
    expect(points.find((p) => p.dateKey === "2026-05-04")?.total).toBe(0)
  })

  it("ignores expenses outside the month", () => {
    const expenses = [
      mkExpense("2026-04-30", 999),
      mkExpense("2026-06-01", 999),
      mkExpense("2026-05-15", 12),
    ]
    const points = computeDailySpending(expenses, "2026-05-01")
    const total = points.reduce((sum, p) => sum + p.total, 0)
    expect(total).toBe(12)
  })

  it("is exactly zero on a day whose refund cancels its expenses", () => {
    const points = computeDailySpending(
      [mkExpense("2026-05-03", 0.3), mkExpense("2026-05-03", -0.1), mkExpense("2026-05-03", -0.2)],
      "2026-05-01"
    )
    expect(points[2].total).toBeCloseTo(0, 10)
    expect(points[2].total < 0).toBe(false)
  })

  it("uses converted_amount, not amount", () => {
    const expenses = [
      mkExpense("2026-05-10", 100, { amount: 500, converted_amount: 100, currency: "BRL" }),
    ]
    const points = computeDailySpending(expenses, "2026-05-01")
    expect(points.find((p) => p.dateKey === "2026-05-10")?.total).toBe(100)
  })
})
