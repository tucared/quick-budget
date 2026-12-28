import { describe, it, expect } from "vitest"
import { leftAfterChoices, pickedSources, pickSource, planMoney, POOL } from "@/lib/add-money"
import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { cents } from "@/lib/money"

const category = (id: string, left: number, more: Partial<CategoryBudget> = {}) =>
  ({ id, name: id, isAllowance: false, allocated: cents(Math.max(left, 0)), left: cents(left), ...more }) as CategoryBudget
const gifts = category("gifts", -2350)
const mine = category("mine", 7200, { isAllowance: true })
const month = (more: Partial<BudgetMonth> = {}) =>
  ({
    planned: cents(100000),
    pool: cents(4000),
    shared: [gifts, category("groceries", 26744), category("trips", 0)],
    allowances: [mine],
    ...more,
  }) as BudgetMonth

const plan = (goal: number, picked: string[], to = gifts, of = month()) => planMoney(of, to, cents(goal), picked)
const gives = (p: ReturnType<typeof plan>) => pickedSources(p).map((s) => [s.id, s.gives])

describe("the sources offered", () => {
  const offered = (more?: Partial<BudgetMonth>, to = gifts) =>
    plan(0, [], to, month(more)).sources.map((s) => [s.name, s.available])

  it("are the pool, then what has money left, without the category itself", () => {
    expect(offered()).toEqual([["Unallocated", 4000], ["groceries", 26744], ["mine", 7200]])
  })

  it("have no pool when everything is allocated, and new money without a target", () => {
    expect(offered({ pool: cents(0) })[0][0]).toBe("groceries")
    expect(offered({ pool: cents(-500) })[0][0]).toBe("groceries")
    expect(offered({ pool: null })[0]).toEqual(["New money", null])
  })

  it("give no more than was allocated, when a refund left more than that", () => {
    expect(offered({ shared: [category("refunded", 3000, { allocated: cents(1000) })] })[1]).toEqual(["refunded", 1000])
  })
})

describe("planMoney", () => {
  it("takes just what the goal needs", () => {
    const enough = plan(0, [POOL])
    expect(enough).toMatchObject({ needed: 2350, missing: 0 })
    expect(gives(enough)).toEqual([[POOL, 2350]])
  })

  it("takes all the first can give, then the next, in the order they were picked", () => {
    expect(gives(plan(5000, [POOL, "groceries"]))).toEqual([[POOL, 4000], ["groceries", 3350]])
    expect(gives(plan(10000, ["mine", POOL, "groceries"]))).toEqual([["mine", 7200], [POOL, 4000], ["groceries", 1150]])
    expect(gives(plan(5000, ["groceries", POOL]))).toEqual([["groceries", 7350]])
  })

  it("says what is missing", () => {
    expect(plan(5000, [POOL]).missing).toBe(3350)
    expect(plan(5000, []).missing).toBe(7350)
    expect(plan(5000, ["gone"]).missing).toBe(7350)
  })

  it("needs nothing when that much is left already", () => {
    const none = plan(5000, [POOL], category("trips", 6000))
    expect(none).toMatchObject({ needed: 0, missing: 0 })
    expect(gives(none)).toEqual([])
  })

  it("asks everything of new money", () => {
    expect(gives(plan(5000, [POOL], gifts, month({ pool: null })))).toEqual([[POOL, 7350]])
  })

  it("moves no more than the target to an allowance, whatever the sources add up to", () => {
    // More was allocated than the target of 100, which goes along and can't go below 0.
    const other = category("other", 0, { isAllowance: true })
    const over = month({
      planned: cents(10000), pool: cents(-6000),
      shared: [category("a", 8000), category("b", 8000)], allowances: [mine, other],
    })
    const short = plan(15000, ["a", "b"], other, over)
    expect(gives(short)).toEqual([["a", 8000], ["b", 2000]])
    expect(short.missing).toBe(5000)
    // Another allowance is outside the target, and so is a shared category that gets money.
    expect(plan(15000, ["a", "b", "mine"], other, over).missing).toBe(0)
    expect(plan(15000, ["a", "b"], category("c", 0), over).missing).toBe(0)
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

describe("pickSource", () => {
  it("adds another source while money is missing", () => {
    expect(pickSource(plan(5000, [POOL]), "groceries")).toEqual([POOL, "groceries"])
  })

  it("replaces the picked ones when they are enough", () => {
    expect(pickSource(plan(0, [POOL]), "groceries")).toEqual(["groceries"])
  })

  it("drops a picked one, and keeps the order of the others", () => {
    expect(pickSource(plan(20000, ["mine", POOL, "groceries"]), POOL)).toEqual(["mine", "groceries"])
  })
})
