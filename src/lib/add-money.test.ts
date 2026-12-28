import { describe, it, expect } from "vitest"
import { availableAfter, leftAfterChoices, moneySources, pickSource, planMoney, POOL, type MoneySource } from "@/lib/add-money"
import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { cents } from "@/lib/money"

const category = (id: string, left: number, more: Partial<CategoryBudget> = {}) =>
  ({ id, name: id, isAllowance: false, allocated: cents(Math.max(left, 0)), left: cents(left), ...more }) as CategoryBudget
const gifts = category("gifts", -2350)
const month = (more: Partial<BudgetMonth> = {}) =>
  ({
    planned: cents(100000),
    pool: cents(4000),
    shared: [gifts, category("groceries", 26744), category("trips", 0)],
    allowances: [category("mine", 7200, { isAllowance: true })],
    ...more,
  }) as BudgetMonth

const sources: MoneySource[] = [
  { id: POOL, name: "Unallocated", available: cents(4000) },
  { id: "groceries", name: "Groceries", available: cents(26744) },
  { id: "mine", name: "Mine", available: cents(7200) },
]
const plan = (goal: number, picked: string[]) => planMoney(gifts, cents(goal), sources, picked)

describe("moneySources", () => {
  it("offers the pool first, then what has money left, without the category itself", () => {
    expect(moneySources(month(), gifts).map((s) => [s.name, s.available])).toEqual([
      ["Unallocated", 4000], ["groceries", 26744], ["mine", 7200],
    ])
  })

  it("has no pool when everything is allocated, and new money without a target", () => {
    expect(moneySources(month({ pool: cents(0) }), gifts)[0].id).toBe("groceries")
    expect(moneySources(month({ pool: cents(-500) }), gifts)[0].id).toBe("groceries")
    expect(moneySources(month({ pool: null }), gifts)[0]).toEqual({ id: POOL, name: "New money", available: null })
  })

  it("offers no more than was allocated, when a refund left more than that", () => {
    const refunded = category("refunded", 3000, { allocated: cents(1000) })
    expect(moneySources(month({ shared: [refunded] }), gifts)[1].available).toBe(1000)
  })

  it("offers an allowance no more of a shared category than the target, which goes along", () => {
    const { allowances } = month()
    const overAllocated = month({ planned: cents(5000), pool: cents(-21744) })
    expect(moneySources(overAllocated, allowances[0])[0]).toMatchObject({ id: "groceries", available: 5000 })
    expect(moneySources(overAllocated, gifts)[0]).toMatchObject({ id: "groceries", available: 26744 })
  })
})

describe("leftAfterChoices", () => {
  it.each([
    [-2350, [0, 5000, 10000]],
    [0, [5000, 10000, 15000]],
    [6744, [10000, 15000, 20000]],
    [10000, [15000, 20000, 25000]],
  ])("with %s left offers %s", (left, choices) => {
    expect(leftAfterChoices(cents(left))).toEqual(choices)
  })
})

describe("planMoney", () => {
  it("takes just what the goal needs", () => {
    expect(plan(0, [POOL])).toEqual({ takes: [{ id: POOL, amount: 2350 }], missing: 0, needed: 2350 })
  })

  it("takes all the first can give, then the next", () => {
    expect(plan(5000, [POOL, "groceries"])).toEqual({
      takes: [{ id: POOL, amount: 4000 }, { id: "groceries", amount: 3350 }], missing: 0, needed: 7350,
    })
    expect(plan(5000, ["groceries", POOL]).takes).toEqual([{ id: "groceries", amount: 7350 }])
  })

  it("says what is missing", () => {
    expect(plan(5000, [POOL]).missing).toBe(3350)
    expect(plan(5000, []).missing).toBe(7350)
    expect(plan(5000, ["gone"]).missing).toBe(7350)
  })

  it("needs nothing when that much is left already", () => {
    expect(planMoney(category("trips", 6000), cents(5000), sources, [POOL])).toEqual({ takes: [], missing: 0, needed: 0 })
  })

  it("asks everything of new money", () => {
    const newMoney = [{ id: POOL, name: "New money", available: null }]
    expect(planMoney(gifts, cents(5000), newMoney, [POOL]).takes).toEqual([{ id: POOL, amount: 7350 }])
    expect(availableAfter(newMoney[0], plan(5000, [POOL]))).toBeNull()
  })
})

describe("pickSource", () => {
  it("adds another source while money is missing", () => {
    expect(pickSource(plan(5000, [POOL]), "groceries")).toEqual([POOL, "groceries"])
  })

  it("replaces the picked ones when they are enough", () => {
    expect(pickSource(plan(0, [POOL]), "groceries")).toEqual(["groceries"])
  })

  it("drops a picked one", () => {
    expect(pickSource(plan(5000, [POOL, "groceries"]), POOL)).toEqual(["groceries"])
  })
})
