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

type PaceStatus = "unplanned" | "over" | "fully_used" | "critical" | "ahead" | "warning" | "on_track"

interface BudgetPace {
  /** In the currency, exact to the cent. Negative when overspent. */
  remaining: number
  /** Null without a plan: there is nothing to take a percentage of. */
  percentage: number | null
  status: PaceStatus
  /** Null when nothing is planned or spent. */
  label: string | null
}

/**
 * How spending compares with the plan. Every screen shows this, so that they
 * agree. Only the current month has a pace, and it is always today's: an expense
 * entered for another day changes what is spent, not how far the month is.
 */
export function budgetPace({ planned, spent, budgetMonth, today }: PaceInput): BudgetPace {
  // In cents: 0.3 - 0.1 - 0.2 is just below zero in floats, and would be overspent.
  const plannedCents = Math.round(planned * 100)
  const spentCents = Math.round(spent * 100)
  const remainingCents = plannedCents - spentCents
  const percentage = plannedCents > 0 ? (spentCents / plannedCents) * 100 : null

  const status = statusOf(remainingCents, percentage, idealPercentage(budgetMonth, today))
  return { remaining: remainingCents / 100, percentage, status, label: LABELS[status] }
}

function statusOf(remainingCents: number, percentage: number | null, ideal: number | null): PaceStatus {
  if (remainingCents < 0) return "over"
  if (percentage === null) return "unplanned"
  if (remainingCents === 0) return "fully_used"
  if (percentage >= 95) return "critical"
  if (ideal !== null && percentage > ideal * 1.1) return "ahead"
  if (percentage >= 75) return "warning"
  return "on_track"
}

/** What an even spread would have used by the end of today. Null in another month. */
function idealPercentage(budgetMonth: string, today: string): number | null {
  if (monthPrefix(today) !== monthPrefix(budgetMonth)) return null
  return (Number(today.slice(8)) / getDaysInMonth(parseLocalDate(budgetMonth))) * 100
}

const LABELS: Record<PaceStatus, string | null> = {
  unplanned: null,
  over: "Overspent",
  fully_used: "Fully used",
  critical: "Nearly exhausted",
  ahead: "Above pace",
  warning: "Almost there",
  on_track: "On track",
}

const NEUTRAL = { bg: "bg-secondary", border: "border-border", text: "text-muted-foreground", indicator: "bg-[hsl(30,5%,65%)]" }
const ORANGE = { bg: "bg-[hsl(36,40%,94%)]", border: "border-[hsl(36,30%,78%)]", text: "text-[hsl(24,85%,42%)]", indicator: "bg-[hsl(24,85%,42%)]" }

export const PACE_STYLES: Record<PaceStatus, typeof NEUTRAL> = {
  unplanned: NEUTRAL,
  over: { bg: "bg-[hsl(4,40%,96%)]", border: "border-[hsl(4,40%,80%)]", text: "text-[hsl(4,60%,44%)]", indicator: "bg-[hsl(4,60%,44%)]" },
  fully_used: NEUTRAL,
  critical: { bg: "bg-[hsl(20,40%,95%)]", border: "border-[hsl(20,40%,80%)]", text: "text-[hsl(4,60%,44%)]", indicator: "bg-[hsl(4,60%,44%)]" },
  ahead: ORANGE,
  warning: ORANGE,
  on_track: { bg: "bg-[hsl(160,25%,95%)]", border: "border-[hsl(160,20%,80%)]", text: "text-[hsl(160,40%,35%)]", indicator: "bg-[hsl(160,40%,35%)]" },
}
