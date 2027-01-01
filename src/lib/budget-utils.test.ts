import { describe, it, expect } from "vitest"
import {
  addSpending,
  emptySharedRows,
  partitionBudgetSummary,
  unallocatedPool,
  withoutSpending,
} from "@/lib/budget-utils"
import type { BudgetSummary, Category } from "@/lib/types"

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
    category_position: null,
    category_owner_id: null,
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

describe("emptySharedRows", () => {
  it("lists active shared categories, with nothing allocated", () => {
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
    expect(rows.map((r) => r.category_id)).toEqual(["Groceries", "Dining"])
    expect(rows[0]).toMatchObject({ budget_month: "2026-05-01", allocated_amount: 0, remaining_amount: 0 })
  })
})

describe("addSpending", () => {
  const categories = [
    { id: "food", name: "Food", icon: "🛒", household_id: "hh-1", exclude_from_budget_total: false },
  ] as Category[]
  const expense = { category_id: "food", converted_amount: 0.2 }

  it("counts an expense in its category's row, to the cent", () => {
    const row = { category_id: "food", allocated_amount: 10, spent_amount: 0.1 } as BudgetSummary
    const other = { category_id: "other", allocated_amount: 5, spent_amount: 1 } as BudgetSummary
    const [food, untouched] = addSpending([row, other], expense, "2026-05-01", categories)
    expect(food).toMatchObject({ spent_amount: 0.3, remaining_amount: 9.7, percent_spent: 3 })
    expect(untouched).toBe(other)
  })

  it("adds the row of a category that had none", () => {
    expect(addSpending([], expense, "2026-05-01", categories)).toMatchObject([
      { category_id: "food", budget_month: "2026-05-01", allocated_amount: 0, spent_amount: 0.2, remaining_amount: -0.2 },
    ])
  })
})

describe("withoutSpending", () => {
  const row = mkBudgetRow("1", false, { spent_amount: 30.3, remaining_amount: 69.7 })
  const expense = { category_id: "cat-1", converted_amount: 10.1, expense_date: "2026-05-31" }

  it("takes an expense of the category and month out, to the cent", () => {
    expect(withoutSpending(row, [expense])).toMatchObject({ spent_amount: 20.2, remaining_amount: 79.8 })
  })

  it("leaves another category's and another month's row as it is", () => {
    const others = [
      { ...expense, category_id: "cat-2" },
      { ...expense, expense_date: "2026-06-01" },
    ]
    expect(withoutSpending(row, others)).toEqual(row)
  })
})
