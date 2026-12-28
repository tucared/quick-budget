import { describe, it, expect } from "vitest"
import {
  emptySharedRows,
  partitionBudgetSummary,
  targetAfterSave,
  unallocatedPool,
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
