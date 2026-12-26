import { describe, it, expect } from "vitest"
import { budgetPace, PACE_STYLES, type PaceInput } from "@/lib/budget-pace"

// Another month than the budget month, so without a pace, unless a test sets today.
const pace = (spent: number, rest: Partial<PaceInput> = {}) =>
  budgetPace({ planned: 100, spent, budgetMonth: "2026-06-01", today: "2026-07-10", ...rest })

describe("budgetPace: thresholds", () => {
  it.each([
    [0, "On track"],
    [74.99, "On track"],
    [75, "Almost there"],
    [94.99, "Almost there"],
    [95, "Nearly exhausted"],
    [99.99, "Nearly exhausted"],
    [100, "Fully used"],
    [100.01, "Overspent"],
    [150, "Overspent"],
  ])("%s of 100 spent: %s", (spent, label) => {
    expect(pace(spent)).toMatchObject({ label, percentage: spent })
  })
})

describe("budgetPace: today's pace", () => {
  // June 10: a third of the month, so ahead above 36.67%.
  const today = "2026-06-10"

  it.each([
    [36, "On track"],
    [37, "Above pace"],
    [80, "Above pace"],
    [96, "Nearly exhausted"],
    [100, "Fully used"],
    [120, "Overspent"],
  ])("%s of 100 spent on day 10 of 30: %s", (spent, label) => {
    expect(pace(spent, { today }).label).toBe(label)
  })

  it("compares with the days of the budget month", () => {
    const half = { spent: 50, planned: 100, today: "2026-02-14" }
    expect(budgetPace({ ...half, budgetMonth: "2026-02-01" }).label).toBe("On track")
    expect(budgetPace({ ...half, spent: 56, budgetMonth: "2026-02-01" }).label).toBe("Above pace")
  })

  it("has no pace in a past or future month, nor in the same month of another year", () => {
    for (const other of ["2026-05-31", "2026-07-01", "2025-06-01"]) {
      expect(pace(60, { today: other }).label).toBe("On track")
      expect(pace(80, { today: other }).label).toBe("Almost there")
    }
  })
})

describe("budgetPace: exact cents", () => {
  it("is exactly zero, and not overspent, where floats are just below it", () => {
    expect(0.3 - (0.1 + 0.2)).toBeLessThan(0)
    const result = budgetPace({ planned: 0.3, spent: 0.1 + 0.2, budgetMonth: "2026-06-01", today: "2026-06-10" })
    expect(result.remaining).toBe(0)
    expect(result.label).toBe("Fully used")
    expect(pace(0.1 + 0.2, { planned: 0.8, adding: 0.5 }).remaining).toBe(0)
  })

  it("shows one cent over as overspent", () => {
    expect(pace(0.31, { planned: 0.3 })).toMatchObject({ remaining: -0.01, status: "over" })
  })
})

describe("budgetPace: an expense being added", () => {
  it("counts as spent", () => {
    expect(pace(40, { adding: 60.5 })).toEqual(pace(100.5))
    expect(pace(40, { adding: 60.5 }).remaining).toBe(-0.5)
  })

  it("gives back what a refund returns", () => {
    expect(pace(110, { adding: -30 })).toMatchObject({ remaining: 20, percentage: 80, label: "Almost there" })
  })
})

describe("budgetPace: nothing planned", () => {
  it("is neutral, without label or percentage, as long as nothing is spent", () => {
    for (const today of ["2026-06-10", "2026-07-10"]) {
      const result = pace(0, { planned: 0, today })
      expect(result).toEqual({ remaining: 0, percentage: null, status: "unplanned", label: null })
      expect(PACE_STYLES[result.status].text).toBe("text-muted-foreground")
    }
  })

  it("is overspent by any spending, still without a percentage", () => {
    expect(pace(5, { planned: 0 })).toEqual({ remaining: -5, percentage: null, status: "over", label: "Overspent" })
    expect(pace(0, { planned: 0, adding: 5 }).status).toBe("over")
  })

  it("is neutral when refunds exceed the spending", () => {
    expect(pace(0, { planned: 0, adding: -5 })).toMatchObject({ remaining: 5, status: "unplanned" })
  })
})
