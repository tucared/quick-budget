import { describe, expect, it } from "vitest"
import { orderBudgets, orderCategories, ownAllowance } from "@/lib/category-order"
import type { BudgetSummary, Category } from "@/lib/types"

const shared = (name: string, position: number | null = null) =>
  ({ id: name, name, position, owner_id: null, exclude_from_budget_total: false }) as Category
const allowance = (name: string, owner_id: string | null = null) =>
  ({ id: name, name, position: null, owner_id, exclude_from_budget_total: true }) as Category
const names = (categories: Category[]) => categories.map((c) => c.name)

const his = allowance("Alex", "alex")
const hers = allowance("Zoe", "zoe")

describe("orderCategories", () => {
  it("is by name until someone sets an order", () => {
    expect(names(orderCategories([shared("C"), shared("A"), shared("B")], "zoe"))).toEqual(["A", "B", "C"])
  })

  it("puts a category without a place after the placed ones", () => {
    expect(names(orderCategories([shared("A"), shared("B", 2), shared("C", 1)], "zoe"))).toEqual(["C", "B", "A"])
  })

  it("puts the member's own allowance before the others, and all after the shared ones", () => {
    const all = [allowance("Nobody's"), his, hers, shared("Z")]
    expect(names(orderCategories(all, "zoe"))).toEqual(["Z", "Zoe", "Alex", "Nobody's"])
    expect(names(orderCategories(all, "alex"))).toEqual(["Z", "Alex", "Nobody's", "Zoe"])
  })
})

describe("orderBudgets", () => {
  it("orders a month's rows like the categories", () => {
    const all = [his, shared("A"), hers, shared("B", 1)]
    const rows = all.map(
      (c) =>
        ({
          category_name: c.name,
          category_position: c.position,
          category_owner_id: c.owner_id,
          exclude_from_budget_total: c.exclude_from_budget_total,
        }) as BudgetSummary
    )
    expect(orderBudgets(rows, "zoe").map((r) => r.category_name)).toEqual(names(orderCategories(all, "zoe")))
  })
})

describe("ownAllowance", () => {
  it("is the member's, and none for a member without one", () => {
    expect(ownAllowance([shared("A"), his, hers], "zoe")).toBe(hers)
    expect(ownAllowance([shared("A"), his], "zoe")).toBeUndefined()
  })

  it("is not an allowance without an owner when the member is unknown", () => {
    expect(ownAllowance([allowance("Nobody's")], undefined)).toBeUndefined()
  })
})
