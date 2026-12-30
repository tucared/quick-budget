import { describe, it, expect } from "vitest"
import { burndown, smoothPath } from "@/lib/burndown"

const expense = (expense_date: string, converted_amount: number) => ({ expense_date, converted_amount })

describe("burndown", () => {
  it("starts with the whole plan, and has what remains at the end of each day until today", () => {
    const { days, points } = burndown(
      [expense("2026-12-02", 0.1), expense("2026-12-02", 0.2), expense("2026-12-04", 20), expense("2026-12-09", 5)],
      100, "2026-12-01", "2026-12-05"
    )
    expect(days).toBe(31)
    expect(points.map((p) => [p.x, p.remaining])).toEqual([[0, 100], [1, 100], [2, 99.7], [3, 99.7], [4, 79.7], [5, 79.7]])
  })

  it("runs to the end of a past month, and below zero when overspent", () => {
    const { points } = burndown([expense("2026-11-30", 120)], 100, "2026-11-01", "2026-12-05")
    expect(points.slice(-2)).toEqual([{ x: 29, remaining: 100 }, { x: 30, remaining: -20 }])
  })

  it("has only the plan in a month that is still to come", () => {
    expect(burndown([], 100, "2027-01-01", "2026-12-05").points).toEqual([{ x: 0, remaining: 100 }])
  })

  it("marks weekends, also those cut by the start or the end of the month", () => {
    // 1 November 2026 is a Sunday, 31 October a Saturday.
    expect(burndown([], 1, "2026-11-01", "2026-12-05").weekends.slice(0, 2)).toEqual([{ from: 0, to: 1 }, { from: 6, to: 8 }])
    expect(burndown([], 1, "2026-10-01", "2026-12-05").weekends.at(-1)).toEqual({ from: 30, to: 31 })
  })
})

describe("smoothPath", () => {
  // The numbers of each step: two control points and the end.
  const steps = (path: string) => path.split("C").slice(1).map((step) => step.split(/[ ,]/).map(Number))

  it("goes through every point", () => {
    const path = smoothPath([100, 100, 80, 20])
    expect(path).toMatch(/^M0,100C/)
    expect(steps(path).map((s) => s.slice(4))).toEqual([[1, 100], [2, 80], [3, 20]])
  })

  it("stays between the points of each step, so a day without expenses is flat", () => {
    const ys = [100, 100, 99, 20, 20, 19, -40]
    steps(smoothPath(ys)).forEach(([, y1, , y2], i) => {
      const [low, high] = [Math.min(ys[i], ys[i + 1]), Math.max(ys[i], ys[i + 1])]
      for (const y of [y1, y2]) expect(y >= low && y <= high, `step ${i}: ${y}`).toBe(true)
    })
  })

  it("draws a line between two points, and only a start for one", () => {
    expect(steps(smoothPath([10, 4]))).toEqual([[0.333, 8, 0.667, 6, 1, 4]])
    expect(smoothPath([10])).toBe("M0,10")
  })
})
