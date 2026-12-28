import { describe, it, expect } from "vitest"
import { burndown } from "@/lib/burndown"

const expense = (expense_date: string, converted_amount: number) => ({ expense_date, converted_amount })

describe("burndown", () => {
  it("starts with the whole plan, and steps down on the days with expenses until today", () => {
    const { days, steps } = burndown(
      [expense("2026-12-02", 0.1), expense("2026-12-02", 0.2), expense("2026-12-04", 20), expense("2026-12-09", 5)],
      100, "2026-12-01", "2026-12-05"
    )
    expect(days).toBe(31)
    expect(steps).toEqual([
      { x: 0, remaining: 100 },
      { x: 1.5, remaining: 99.7 },
      { x: 3.5, remaining: 79.7 },
      { x: 5, remaining: 79.7 },
    ])
  })

  it("runs to the end of a past month, and below zero when overspent", () => {
    const { steps } = burndown([expense("2026-11-30", 120)], 100, "2026-11-01", "2026-12-05")
    expect(steps.slice(-2)).toEqual([{ x: 29.5, remaining: -20 }, { x: 30, remaining: -20 }])
  })

  it("has only the plan in a month that is still to come", () => {
    expect(burndown([], 100, "2027-01-01", "2026-12-05").steps).toEqual([{ x: 0, remaining: 100 }])
  })

  it("marks weekends, also those cut by the start or the end of the month", () => {
    // 1 November 2026 is a Sunday, 31 October a Saturday.
    expect(burndown([], 1, "2026-11-01", "2026-12-05").weekends.slice(0, 2)).toEqual([{ from: 0, to: 1 }, { from: 6, to: 8 }])
    expect(burndown([], 1, "2026-10-01", "2026-12-05").weekends.at(-1)).toEqual({ from: 30, to: 31 })
  })
})
