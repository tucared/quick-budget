import { getDaysInMonth } from "date-fns"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"

/** One category's allocation and spent, or those of the household's whole month. */
export interface PaceInput {
  /** The allocation. For the whole month the target, or without one the sum of the allocations. */
  planned: number
  /** Includes the expense being entered, if there is one. */
  spent: number
  /** The first of the budget month, "yyyy-MM-dd". */
  budgetMonth: string
  /** The day it is for the person, "yyyy-MM-dd": see useToday. */
  today: string
}

type PaceStatus = "unplanned" | "over" | "ahead" | "on_track"

interface BudgetPace {
  /** In the currency, exact to the cent. Negative when overspent. */
  remaining: number
  /** Null without a plan: there is nothing to take a percentage of. */
  percentage: number | null
  status: PaceStatus
  /** Null in another month than the current one, and without a plan. */
  pace: {
    /** What an even spread would have used by the end of today. */
    percentage: number
    /** How much more is spent than that, in the currency. Negative when it is less. */
    above: number
  } | null
}

/**
 * How spending compares with the plan. Every screen shows this, so that they
 * agree. Only the current month has a pace, and it is always today's: an expense
 * entered for another day changes what is spent, not how far the month is. There
 * is no warning for having used most of it: at the end of a month that is the plan.
 */
export function budgetPace({ planned, spent, budgetMonth, today }: PaceInput): BudgetPace {
  // In cents: 0.3 - 0.1 - 0.2 is just below zero in floats, and would be overspent.
  const plannedCents = Math.round(planned * 100)
  const spentCents = Math.round(spent * 100)
  const remainingCents = plannedCents - spentCents
  const percentage = plannedCents > 0 ? (spentCents / plannedCents) * 100 : null

  const monthUsed = plannedCents > 0 ? shareOfMonth(budgetMonth, today) : null
  const aboveCents = monthUsed === null ? 0 : spentCents - Math.round(plannedCents * monthUsed)
  return {
    remaining: remainingCents / 100,
    percentage,
    status: remainingCents < 0 ? "over" : percentage === null ? "unplanned" : aboveCents > 0 ? "ahead" : "on_track",
    pace: monthUsed === null ? null : { percentage: monthUsed * 100, above: aboveCents / 100 },
  }
}

/** How much of the month is over at the end of today. Null in another month. */
function shareOfMonth(budgetMonth: string, today: string): number | null {
  if (monthPrefix(today) !== monthPrefix(budgetMonth)) return null
  return Number(today.slice(8)) / getDaysInMonth(parseLocalDate(budgetMonth))
}

interface PaceStyle { bg: string; border: string; text: string; indicator: string }

export const PACE_STYLES: Record<PaceStatus, PaceStyle> = {
  unplanned: { bg: "bg-secondary", border: "border-border", text: "text-muted-foreground", indicator: "bg-[hsl(30,5%,65%)]" },
  over: { bg: "bg-[hsl(4,40%,96%)]", border: "border-[hsl(4,40%,80%)]", text: "text-[hsl(4,60%,44%)]", indicator: "bg-[hsl(4,60%,44%)]" },
  ahead: { bg: "bg-[hsl(36,40%,94%)]", border: "border-[hsl(36,30%,78%)]", text: "text-[hsl(24,85%,42%)]", indicator: "bg-[hsl(24,85%,42%)]" },
  on_track: { bg: "bg-[hsl(160,25%,95%)]", border: "border-[hsl(160,20%,80%)]", text: "text-[hsl(160,40%,35%)]", indicator: "bg-[hsl(160,40%,35%)]" },
}
