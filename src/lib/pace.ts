import { getDaysInMonth } from "date-fns"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"
import { minus, type Cents } from "@/lib/money"

/** Neutral says nothing is wrong, so it is what most categories are. */
export type Tone = "neutral" | "ahead" | "over"

/** The bar of a plan, in fractions of its width. */
export interface PaceBar {
  /** How far it is filled in grey. */
  filled: number
  /** Where the part that is too much ends. It starts at `filled`, in the color of the tone. */
  excessTo: number
  /** Where an even spread would be at the end of today. Null in another month. */
  today: number | null
}

export interface Pace {
  /** Negative when overspent. */
  left: Cents
  tone: Tone
  bar: PaceBar
}

/** Spending a little faster than an even spread is no news. */
const TOLERANCE = 1.1

/**
 * How spending compares with a plan: an allocation, or the household's whole month.
 * Every screen shows this, so that they agree.
 *
 * Only the current month has a pace, and it is always today's: an expense entered
 * for another day changes what is spent, not how far the month is. In any other
 * month a plan is overspent, or nothing.
 *
 * The bar is as wide as the plan. When overspent it is as wide as what was spent,
 * so the mark of today slides left: the further, the more was overspent.
 */
export function paceOf(plan: { planned: Cents; spent: Cents; budgetMonth: string; today: string }): Pace {
  const { planned, spent } = plan
  const elapsed = monthElapsed(plan.budgetMonth, plan.today)

  const width = Math.max(planned, spent, 1)
  const at = (amount: number) => Math.min(Math.max(amount / width, 0), 1)
  const today = elapsed === null || planned <= 0 ? null : at(planned * elapsed)

  const left = minus(planned, spent)
  if (left < 0) return { left, tone: "over", bar: { filled: at(Math.max(planned, 0)), excessTo: 1, today } }
  if (today !== null && elapsed !== null && spent > planned * elapsed * TOLERANCE) {
    return { left, tone: "ahead", bar: { filled: today, excessTo: at(spent), today } }
  }
  return { left, tone: "neutral", bar: { filled: at(spent), excessTo: at(spent), today } }
}

/** The part of the month gone by the end of today. Null in another month. */
export function monthElapsed(budgetMonth: string, today: string): number | null {
  if (monthPrefix(today) !== monthPrefix(budgetMonth)) return null
  return Number(today.slice(8)) / getDaysInMonth(parseLocalDate(budgetMonth))
}
