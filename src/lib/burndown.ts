import { getDaysInMonth } from "date-fns"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"
import type { Expense } from "@/lib/types"

/**
 * What the burndown chart draws. Its x axis is the month in days: day 1 runs from
 * 0 to 1, so that the plan starts whole and is used up at the end of the last day.
 */
export interface Burndown {
  days: number
  /** What remains at the end of each day until today, after the whole plan at 0. */
  points: { x: number; remaining: number }[]
  /** Each from the start of its first day to the end of its last. */
  weekends: { from: number; to: number }[]
}

/**
 * A smooth SVG path through points one apart, that never goes above or below its
 * neighbours: money doesn't come back between two days (monotone cubic interpolation).
 */
export function smoothPath(ys: number[]): string {
  const steps = ys.slice(1).map((y, i) => y - ys[i])
  const inner = steps.slice(1).map((next, i) => {
    const before = steps[i]
    return before * next <= 0 ? 0 : Math.sign(next) * Math.min(2 * Math.abs(before), 2 * Math.abs(next), Math.abs(before + next) / 2)
  })
  const slopes = [
    inner.length ? (3 * steps[0] - inner[0]) / 2 : steps[0],
    ...inner,
    inner.length ? (3 * steps.at(-1)! - inner.at(-1)!) / 2 : steps[0],
  ]
  const n = (value: number) => +value.toFixed(3)
  return ys
    .map((y, x) =>
      x === 0
        ? `M0,${n(y)}`
        : `C${n(x - 2 / 3)},${n(ys[x - 1] + slopes[x - 1] / 3)} ${n(x - 1 / 3)},${n(y - slopes[x] / 3)} ${x},${n(y)}`
    )
    .join("")
}

export function burndown(
  expenses: Pick<Expense, "expense_date" | "converted_amount">[],
  planned: number,
  budgetMonth: string,
  today: string
): Burndown {
  const month = monthPrefix(budgetMonth)
  const days = getDaysInMonth(parseLocalDate(budgetMonth))
  const firstWeekday = parseLocalDate(budgetMonth).getDay() // 0 is Sunday

  const spentOn = new Map<string, number>()
  for (const { expense_date, converted_amount } of expenses) {
    spentOn.set(expense_date, (spentOn.get(expense_date) ?? 0) + Math.round(converted_amount * 100))
  }

  let remaining = Math.round(planned * 100)
  const points = [{ x: 0, remaining: remaining / 100 }]
  const weekends: Burndown["weekends"] = []
  for (let day = 1; day <= days; day++) {
    const weekday = (firstWeekday + day - 1) % 7
    if (weekday === 6) weekends.push({ from: day - 1, to: Math.min(day + 1, days) })
    if (weekday === 0 && day === 1) weekends.push({ from: 0, to: 1 })

    const date = `${month}-${String(day).padStart(2, "0")}`
    if (date > today) continue
    remaining -= spentOn.get(date) ?? 0
    points.push({ x: day, remaining: remaining / 100 })
  }
  return { days, points, weekends }
}
