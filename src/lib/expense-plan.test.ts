import { describe, it, expect } from "vitest"
import { capAfterPicking, openExpense, planExpense, type ExpenseEntry } from "./expense-plan"
import { toCents, toDecimal } from "./money"
import type { Expense } from "./types"

const dining = { id: "dining", exclude_from_budget_total: false, cap_amount: 10 }
const groceries = { id: "groceries", exclude_from_budget_total: false, cap_amount: null }
const one = { id: "allowance-1", exclude_from_budget_total: true, cap_amount: null }
const two = { id: "allowance-2", exclude_from_budget_total: true, cap_amount: null }
const active = [dining, groceries, one, two]

// The amounts in these tests are written as people write them.
const eur = toCents

function entry(overrides: Partial<ExpenseEntry> = {}): ExpenseEntry {
  return { amount: eur(25), currency: "EUR", categoryId: "dining", applyCap: true, overflowCategoryId: null, ...overrides }
}

function row(category_id: string, amount: number, overrides: Partial<Expense> = {}): Expense {
  return {
    id: `${category_id}-row`,
    logged_by_user_id: "user-1",
    household_id: "hh-1",
    category_id,
    is_cash: false,
    amount,
    currency: "EUR",
    converted_amount: amount,
    converted_currency: "EUR",
    exchange_rate: 1,
    expense_date: "2026-05-15",
    description: null,
    split_group_id: null,
    created_at: "2026-05-15T10:00:00Z",
    updated_at: "2026-05-15T10:00:00Z",
    ...overrides,
  }
}

// [category, amount, converted amount] of each part: what gets written.
const written = (plan: ReturnType<typeof planExpense>) =>
  plan.parts.map((p) => [p.categoryId, toDecimal(p.amount), toDecimal(p.converted)])

describe("planExpense for a new expense", () => {
  it("writes one expense under the cap, or without a cap", () => {
    const underCap = planExpense(entry({ amount: eur(10) }), 1, active)
    expect(written(underCap)).toEqual([["dining", 10, 10]])
    expect(underCap.overflow).toBeNull()
    expect(written(planExpense(entry({ categoryId: "groceries" }), 1, active))).toEqual([["groceries", 25, 25]])
    expect(written(planExpense(entry({ categoryId: "allowance-1" }), 1, active))).toEqual([["allowance-1", 25, 25]])
  })

  it("splits above the cap: the cap, and the rest in the picked allowance", () => {
    const plan = planExpense(entry({ overflowCategoryId: "allowance-2" }), 1, active)
    expect(written(plan)).toEqual([["dining", 10, 10], ["allowance-2", 15, 15]])
    expect(plan.overflow).not.toBeNull()
  })

  it("keeps the first half at the cap and the sum at what was entered, in another currency", () => {
    const { parts } = planExpense(entry({ amount: eur(55.55), currency: "BRL" }), 0.189, active)
    expect(parts[0].converted).toBe(eur(10))
    expect(parts[0].amount + parts[1].amount).toBe(eur(55.55))
  })

  it("writes one expense when Cap is not ticked, and still offers it", () => {
    const plan = planExpense(entry({ applyCap: false }), 1, active)
    expect(written(plan)).toEqual([["dining", 25, 25]])
    expect(plan.overflow).not.toBeNull()
  })

  it("falls back to the first allowance when the remembered one is not active", () => {
    expect(planExpense(entry({ overflowCategoryId: "gone" }), 1, active).overflowCategoryId).toBe("allowance-1")
  })

  it("has nothing to split when the rest is no whole cent in one of the currencies", () => {
    // 2.00 is worth exactly the cap. A cent more is five in the base currency.
    expect(planExpense(entry({ amount: eur(2), currency: "GBP" }), 5, active).overflow).toBeNull()
    expect(written(planExpense(entry({ amount: eur(2.01), currency: "GBP" }), 5, active))).toEqual([
      ["dining", 2, 10], ["allowance-1", 0.01, 0.05],
    ])
    // Worth 10.004: the rest rounds to 0.00, which the database refuses.
    expect(planExpense(entry({ amount: eur(100.04), currency: "BRL" }), 0.1, active).overflow).toBeNull()
  })

  it("says what an allowance would pay, also when it doesn't", () => {
    expect(planExpense(entry(), 1, active).overflow).toBe(eur(15))
    expect(planExpense(entry({ applyCap: false }), 1, active).overflow).toBe(eur(15))
  })

  it("can't split without an allowance", () => {
    const plan = planExpense(entry(), 1, [dining])
    expect(written(plan)).toEqual([["dining", 25, 25]])
    expect(plan.overflow).toBeNull()
  })

  it("plans nothing while the amount, category or rate is missing", () => {
    for (const plan of [
      planExpense(entry({ amount: eur(0) }), 1, active),
      planExpense(entry({ categoryId: "" }), 1, active),
      planExpense(entry(), null, active),
    ]) {
      expect(plan).toEqual({ parts: [], overflow: null, overflowCategoryId: "allowance-1" })
    }
  })
})

describe("planExpense for an opened single expense", () => {
  // Stored a cent lower than recalculating gives, 3.78, to tell the two apart.
  const opened = openExpense(
    [row("dining", 20, { currency: "BRL", converted_amount: 3.77, exchange_rate: 0.189 })],
    active,
  )

  it("starts from what is stored", () => {
    expect(opened.entry).toEqual({
      amount: eur(20), currency: "BRL", categoryId: "dining", applyCap: false, overflowCategoryId: null,
    })
  })

  it("keeps the stored amounts, and recalculates once something changed", () => {
    expect(written(planExpense(opened.entry, 0.189, active, opened))).toEqual([["dining", 20, 3.77]])
    expect(written(planExpense({ ...opened.entry, categoryId: "groceries" }, 0.189, active, opened))).toEqual([
      ["groceries", 20, 3.78],
    ])
  })

  it("compares the rate as the database stores it, with 6 decimals", () => {
    expect(written(planExpense(opened.entry, 0.1890000001, active, opened))).toEqual([["dining", 20, 3.77]])
    expect(written(planExpense(opened.entry, 0.2, active, opened))).toEqual([["dining", 20, 4]])
  })

  it("stays as stored when Cap is ticked and there is nothing to cap", () => {
    expect(written(planExpense({ ...opened.entry, applyCap: true }, 0.189, active, opened))).toEqual([
      ["dining", 20, 3.77],
    ])
  })

  it("above the cap, stays single until Cap is ticked", () => {
    const above = openExpense([row("dining", 25)], active)
    const plan = planExpense(above.entry, 1, active, above)
    expect(written(plan)).toEqual([["dining", 25, 25]])
    expect(plan.overflow).not.toBeNull()
    expect(written(planExpense({ ...above.entry, applyCap: true }, 1, active, above))).toEqual([
      ["dining", 10, 10], ["allowance-1", 15, 15],
    ])
  })
})

describe("planExpense for an opened split", () => {
  // Split when the cap was 8, into an allowance that is no longer active.
  const siblings = [row("old-allowance", 17), row("dining", 8)]
  const asStored = [["dining", 8, 8], ["old-allowance", 17, 17]]
  const opened = openExpense(siblings, active)
  const noCap = [{ ...dining, cap_amount: null }, groceries, one, two]

  it("starts from what is stored, the capped half first", () => {
    expect(opened.rows.map((r) => r.id)).toEqual(["dining-row", "old-allowance-row"])
    expect(opened.entry).toEqual({
      amount: eur(25), currency: "EUR", categoryId: "dining", applyCap: true, overflowCategoryId: "old-allowance",
    })
  })

  it("stays as stored when the cap changed, was removed, or its category was deactivated", () => {
    for (const categories of [active, noCap, [groceries, one, two], []]) {
      const plan = planExpense(opened.entry, 1, categories, opened)
      expect(written(plan)).toEqual(asStored)
      expect(plan.overflow).not.toBeNull()
    }
  })

  it("recognizes the total when adding the halves is a fraction of a cent off", () => {
    // 10.1 + 20.2 is 30.299999999999997 in JavaScript.
    const cents = openExpense([row("dining", 10.1), row("allowance-1", 20.2)], active)
    expect(written(planExpense({ ...cents.entry, amount: eur(30.3) }, 1, active, cents))).toEqual([
      ["dining", 10.1, 10.1], ["allowance-1", 20.2, 20.2],
    ])
  })

  it("keeps offering Cap after it was unticked, so the stored split can come back", () => {
    const plan = planExpense({ ...opened.entry, applyCap: false }, 1, noCap, opened)
    expect(written(plan)).toEqual([["dining", 25, 25]])
    expect(plan.overflow).not.toBeNull()
  })

  it("recalculates with today's cap, in its own allowance, when the amount or rate changed", () => {
    expect(written(planExpense({ ...opened.entry, amount: eur(30) }, 1, active, opened))).toEqual([
      ["dining", 10, 10], ["old-allowance", 20, 20],
    ])
    expect(written(planExpense(opened.entry, 2, active, opened))).toEqual([
      ["dining", 5, 10], ["old-allowance", 20, 40],
    ])
    expect(written(planExpense({ ...opened.entry, amount: eur(30) }, 1, [dining], opened))).toEqual([
      ["dining", 10, 10], ["old-allowance", 20, 20],
    ])
  })

  it("only moves the overflow when another allowance is picked, whatever today's cap is", () => {
    const moved = { ...opened.entry, overflowCategoryId: "allowance-2" }
    for (const categories of [active, noCap, [groceries, one, two]]) {
      const plan = planExpense(moved, 1, categories, opened)
      expect(written(plan)).toEqual([["dining", 8, 8], ["allowance-2", 17, 17]])
      expect(plan.overflow).not.toBeNull()
    }
    expect(written(planExpense({ ...moved, amount: eur(30) }, 1, active, opened))).toEqual([
      ["dining", 10, 10], ["allowance-2", 20, 20],
    ])
  })

  it("becomes one expense when it changes and today's cap is gone or unknown", () => {
    for (const categories of [noCap, [groceries, one, two]]) {
      expect(written(planExpense({ ...opened.entry, amount: eur(30) }, 1, categories, opened))).toEqual([["dining", 30, 30]])
    }
  })
})

describe("planExpense for a refund", () => {
  const opened = openExpense([row("dining", -25)], active)

  it("stays negative, and is never capped", () => {
    expect(opened.entry.amount).toBe(eur(25))
    for (const [amount, expected] of [[25, -25], [30, -30]]) {
      const plan = planExpense({ ...opened.entry, amount: eur(amount), applyCap: true }, 1, active, opened)
      expect(written(plan)).toEqual([["dining", expected, expected]])
      expect(plan.overflow).toBeNull()
    }
  })
})

describe("capAfterPicking", () => {
  const single = openExpense([row("dining", 25)], active)
  const split = openExpense([row("dining", 10), row("allowance-1", 15)], active)

  it("ticks Cap for another category", () => {
    expect(capAfterPicking("groceries", single)).toBe(true)
    expect(capAfterPicking("groceries", split)).toBe(true)
  })

  it("goes back to what it was on opening with the opened category, so nothing changed", () => {
    expect(capAfterPicking("dining", split)).toBe(true)
    const applyCap = capAfterPicking("dining", single)
    expect(written(planExpense({ ...single.entry, applyCap }, 1, active, single))).toEqual([["dining", 25, 25]])
  })
})
