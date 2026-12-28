import { describe, it, expect } from "vitest"
import { leftAfterChoices, pickSource, planFunds, POOL, type FundsMonth } from "@/lib/add-funds"
import type { BudgetSummary } from "@/lib/types"

const row = (id: string, left: number, more: Partial<BudgetSummary> = {}) =>
  ({
    category_id: id, category_name: id, exclude_from_budget_total: false,
    allocated_amount: Math.max(left, 0), remaining_amount: left, ...more,
  }) as BudgetSummary
const gifts = row("gifts", -23.5)
const mine = row("mine", 72, { exclude_from_budget_total: true })
const month: FundsMonth = {
  budgets: [gifts, row("trips", 0), row("groceries", 267.44), mine],
  target: { amount: 1000, unallocated: 40 },
}

const plan = (goal: number, picked: string[], dest = gifts, of = month) => planFunds(of, dest, goal, picked)
const gives = (p: ReturnType<typeof plan>) => p.picked.map((id) => [id, p.sources.find((s) => s.id === id)!.gives])

describe("the sources offered", () => {
  const offered = (of: FundsMonth) => plan(0, [], gifts, of).sources.map((s) => [s.id, s.available])

  it("are the pool, then what has most left, without the category itself", () => {
    expect(offered(month)).toEqual([[POOL, 4000], ["groceries", 26744], ["mine", 7200]])
  })

  it("have no pool when everything is allocated, and new money without a target", () => {
    expect(offered({ ...month, target: { amount: 1000, unallocated: 0 } })[0][0]).toBe("groceries")
    expect(offered({ ...month, target: { amount: 1000, unallocated: -5 } })[0][0]).toBe("groceries")
    expect(offered({ budgets: month.budgets })[0]).toEqual([POOL, null])
  })

  it("give no more than was allocated, when a refund left more than that", () => {
    expect(offered({ ...month, budgets: [row("refunded", 30, { allocated_amount: 10 })] })[1]).toEqual(["refunded", 1000])
  })
})

describe("planFunds", () => {
  it("takes just what the goal needs", () => {
    expect(plan(0, [POOL])).toMatchObject({ needed: 2350, missing: 0 })
    expect(gives(plan(0, [POOL]))).toEqual([[POOL, 2350]])
  })

  it("takes all the first can give, then the next, in the order they were picked", () => {
    expect(gives(plan(5000, [POOL, "groceries"]))).toEqual([[POOL, 4000], ["groceries", 3350]])
    expect(gives(plan(5000, ["groceries", POOL]))).toEqual([["groceries", 7350]])
  })

  it("says what is missing", () => {
    expect(plan(5000, [POOL]).missing).toBe(3350)
    expect(plan(5000, ["gone"]).missing).toBe(7350)
  })

  it("needs nothing when that much is left already", () => {
    expect(plan(5000, [POOL], row("trips", 60))).toMatchObject({ needed: 0, missing: 0, picked: [] })
  })

  it("asks everything of new money", () => {
    expect(gives(plan(5000, [POOL], gifts, { budgets: month.budgets }))).toEqual([[POOL, 7350]])
  })

  it("moves no more than the target to an allowance, whatever the sources add up to", () => {
    const other = row("other", 0, { exclude_from_budget_total: true })
    const over = { budgets: [row("a", 80), row("b", 80), mine, other], target: { amount: 100, unallocated: -60 } }
    const short = plan(15000, ["a", "b"], other, over)
    expect(gives(short)).toEqual([["a", 8000], ["b", 2000]])
    expect(short.missing).toBe(5000)
    // Another allowance is outside the target, and so is a shared category that gets money.
    expect(plan(15000, ["a", "b", "mine"], other, over).missing).toBe(0)
    expect(plan(15000, ["a", "b"], row("c", 0), over).missing).toBe(0)
  })
})

describe("leftAfterChoices", () => {
  it.each([
    [-2350, [0, 5000, 10000]],
    [0, [5000, 10000, 15000]],
    [6744, [10000, 15000, 20000]],
    [10000, [15000, 20000, 25000]],
  ])("with %s left offers %s", (left, choices) => {
    expect(leftAfterChoices(left)).toEqual(choices)
  })
})

describe("pickSource", () => {
  it("adds another source while money is missing, and replaces when there is enough", () => {
    expect(pickSource(plan(5000, [POOL]), "groceries")).toEqual([POOL, "groceries"])
    expect(pickSource(plan(0, [POOL]), "groceries")).toEqual(["groceries"])
  })

  it("drops a picked one, and keeps the order of the others", () => {
    expect(pickSource(plan(20000, ["mine", POOL, "groceries"]), POOL)).toEqual(["mine", "groceries"])
  })
})
