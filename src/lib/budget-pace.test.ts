import { describe, it, expect } from "vitest"
import { budgetPace, PACE_STYLES, type PaceInput } from "@/lib/budget-pace"

// Another month than the budget month, so without a pace, unless a test sets today.
const pace = (spent: number, rest: Partial<PaceInput> = {}) =>
  budgetPace({ planned: 100, spent, budgetMonth: "2026-06-01", today: "2026-07-10", ...rest })

describe("budgetPace: another month", () => {
  it("is on track until it is overspent, whatever part of it is used", () => {
    for (const today of ["2026-05-31", "2026-07-01", "2025-06-01"]) {
      for (const spent of [0, 60, 99.99, 100]) {
        expect(pace(spent, { today })).toMatchObject({ status: "on_track", percentage: spent, pace: null })
      }
      expect(pace(100.01, { today })).toMatchObject({ status: "over", pace: null })
    }
  })
})

describe("budgetPace: today's pace", () => {
  it.each([
    [33.33, "on_track", 0],
    [33.34, "ahead", 0.01],
    [20, "on_track", -13.33],
    [100, "ahead", 66.67],
    [120, "over", 86.67],
  ])("%s of 100 spent on day 10 of 30: %s", (spent, status, above) => {
    const result = pace(spent, { today: "2026-06-10" })
    expect(result.status).toBe(status)
    expect(result.pace?.above).toBe(above)
    expect(result.pace?.percentage).toBeCloseTo(33.33)
  })

  it("allows for all of the plan on the last day", () => {
    expect(pace(100, { today: "2026-06-30" }).status).toBe("on_track")
    expect(pace(98, { today: "2026-06-29" }).status).toBe("ahead")
  })

  it("compares with the days of the budget month", () => {
    expect(pace(50, { budgetMonth: "2026-02-01", today: "2026-02-14" }).pace).toEqual({ percentage: 50, above: 0 })
  })
})

describe("budgetPace: exact cents", () => {
  it("is exactly zero, and not overspent, where floats are just below it", () => {
    expect(0.3 - (0.1 + 0.2)).toBeLessThan(0)
    expect(pace(0.1 + 0.2, { planned: 0.3 })).toMatchObject({ remaining: 0, status: "on_track" })
    expect(pace(0.7 + 0.1, { planned: 0.8 }).remaining).toBe(0)
  })

  it("shows one cent over as overspent", () => {
    expect(pace(0.31, { planned: 0.3 })).toMatchObject({ remaining: -0.01, status: "over" })
  })
})

describe("budgetPace: nothing planned", () => {
  it("is neutral, without percentage or pace, as long as nothing is spent", () => {
    for (const today of ["2026-06-10", "2026-07-10"]) {
      const result = pace(0, { planned: 0, today })
      expect(result).toEqual({ remaining: 0, percentage: null, status: "unplanned", pace: null })
      expect(PACE_STYLES[result.status].text).toBe("text-muted-foreground")
    }
  })

  it("is overspent by any spending", () => {
    expect(pace(5, { planned: 0 })).toEqual({ remaining: -5, percentage: null, status: "over", pace: null })
  })

  it("is neutral when refunds exceed the spending", () => {
    expect(pace(-5, { planned: 0 })).toMatchObject({ remaining: 5, status: "unplanned" })
  })
})
