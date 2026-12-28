import { getDaysInMonth } from "date-fns"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"
import type { Expense } from "@/lib/types"

/**
 * What the burndown chart draws. Its x axis is the month in days: day 1 runs from
 * 0 to 1, so that the plan starts whole and is used up at the end of the last day.
 */
export interface Burndown {
  days: number
  /** Steps: what remains from x on. A day's expenses count from the middle of it. */
  steps: { x: number; remaining: number }[]
  /** Each from the start of its first day to the end of its last. */
  weekends: { from: number; to: number }[]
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
  const steps = [{ x: 0, remaining: remaining / 100 }]
  const weekends: Burndown["weekends"] = []
  for (let day = 1; day <= days; day++) {
    const weekday = (firstWeekday + day - 1) % 7
    if (weekday === 6) weekends.push({ from: day - 1, to: Math.min(day + 1, days) })
    if (weekday === 0 && day === 1) weekends.push({ from: 0, to: 1 })

    const date = `${month}-${String(day).padStart(2, "0")}`
    if (date > today) continue
    const spent = spentOn.get(date)
    if (spent) steps.push({ x: day - 0.5, remaining: (remaining -= spent) / 100 })
    if (day === days || date === today) steps.push({ x: day, remaining: remaining / 100 })
  }
  return { days, steps, weekends }
}
