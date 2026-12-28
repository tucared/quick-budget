import { describe, it, expect } from "vitest"
import { cents } from "@/lib/money"
import { paceOf } from "@/lib/pace"

// June has 30 days: on the 15th, an even spread of 100 is 50.
const pace = (spent: number, { planned = 10000, today = "2026-06-15", budgetMonth = "2026-06-01" } = {}) =>
  paceOf({ planned: cents(planned), spent: cents(spent), budgetMonth, today })

describe("tone", () => {
  it.each([
    [0, "neutral"],
    [5000, "neutral"],
    [5500, "neutral"], // a little ahead is no news
    [5501, "ahead"],
    [10000, "ahead"],
    [10001, "over"],
  ])("%s cents of 100 spent halfway the month: %s", (spent, tone) => {
    expect(pace(spent).tone).toBe(tone)
  })

  it("isn't alarmed by a category that is nearly used up when the month is too", () => {
    expect(pace(9900, { today: "2026-06-30" }).tone).toBe("neutral")
    expect(pace(10000, { today: "2026-06-30" }).tone).toBe("neutral")
  })

  it("compares with the days of the budget month", () => {
    const february = { budgetMonth: "2026-02-01", today: "2026-02-14" } // 14 of 28: half
    expect(pace(5500, february).tone).toBe("neutral")
    expect(pace(5600, february).tone).toBe("ahead")
  })

  it("only knows overspent in another month, nor in the same month of another year", () => {
    for (const today of ["2026-05-31", "2026-07-01", "2025-06-15"]) {
      expect(pace(9862, { today }).tone).toBe("neutral")
      expect(pace(10001, { today }).tone).toBe("over")
    }
  })

  it("has nothing to say about a category without a plan, until something is spent", () => {
    expect(pace(0, { planned: 0 })).toMatchObject({ left: 0, tone: "neutral" })
    expect(pace(500, { planned: 0 })).toMatchObject({ left: -500, tone: "over" })
    expect(pace(-500, { planned: 0 })).toMatchObject({ left: 500, tone: "neutral" })
  })
})

describe("bar", () => {
  it("is as wide as the plan", () => {
    expect(pace(2500).bar).toEqual({ filled: 0.25, excessTo: 0.25, today: 0.5 })
  })

  it("colors only what is past today when ahead", () => {
    expect(pace(8000).bar).toEqual({ filled: 0.5, excessTo: 0.8, today: 0.5 })
  })

  it("is as wide as what was spent when overspent, so that today's mark slides left", () => {
    expect(pace(20000).bar).toEqual({ filled: 0.5, excessTo: 1, today: 0.25 })
    expect(pace(40000).bar).toEqual({ filled: 0.25, excessTo: 1, today: 0.125 })
  })

  it("has no mark in another month, or without a plan", () => {
    expect(pace(2500, { today: "2026-07-01" }).bar.today).toBeNull()
    expect(pace(500, { planned: 0 }).bar).toEqual({ filled: 0, excessTo: 1, today: null })
  })

  it("stays inside its width with a refund", () => {
    expect(pace(-500).bar).toEqual({ filled: 0, excessTo: 0, today: 0.5 })
  })
})
