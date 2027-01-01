import type { BudgetTemplate } from "@/lib/client/data"
import { answered, askedFor, isBehind, isNewest, outdated, startOrder, type LoadOrder } from "@/lib/load-order"
import type { BudgetSummary, ExpenseWithDetails, MonthlyBudgetTarget } from "@/lib/types"

/** What a reload brings: all of it, so that the newest answer is always complete. */
export interface MonthAmounts {
  budgets: BudgetSummary[]
  allowances: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  /** Not the month's, but loaded with it: the editor fills from it without a wait. */
  template: BudgetTemplate
  expenses: ExpenseWithDetails[]
}

/** What the budget page holds about the month on screen, in one object: see nextBudgetMonth. */
export interface BudgetMonth extends MonthAmounts {
  budgetMonth: string // yyyy-MM-dd
  /** The server's array these amounts started from. */
  startedFrom: BudgetSummary[]
  /** Why the newest reload failed, or empty. */
  error: string
  order: LoadOrder
  /** An own save is under way: no answer is new enough until it is done. */
  saving: boolean
  /** `order.asked` when the page began to open another month: the server's answer has all until then. */
  openingSince: number | null
}

/** `number` is from nextNumber: taken when it happened, not when React handles the event. */
export type MonthEvent =
  /** Something changed, and a reload will come. */
  | { type: "news"; number: number }
  | { type: "asked"; number: number }
  | { type: "answered"; number: number; amounts: MonthAmounts }
  | { type: "failed"; number: number; error: string }
  | { type: "saving" }
  /** Also after a save that failed: some of it may have been saved. */
  | { type: "saved" }
  | { type: "openingAnother" }

export type BudgetMonthEvent =
  /** `kept`: Next kept it from before, so it may be old. */
  | { type: "fromServer"; budgetMonth: string; amounts: MonthAmounts; kept: boolean }
  /** `budgetMonth` is the month it is about: it may come when another is on screen. */
  | (MonthEvent & { budgetMonth: string })

export const startBudgetMonth = (budgetMonth: string, amounts: MonthAmounts, kept: boolean): BudgetMonth => ({
  ...amounts,
  budgetMonth,
  startedFrom: amounts.budgets,
  error: "",
  order: kept ? outdated(startOrder()) : startOrder(),
  saving: false,
  openingSince: null,
})

/** Whether newer amounts are due. What is shown may be old, so nothing may be saved from it. */
export const isStale = ({ saving, order }: BudgetMonth) => saving || isBehind(order)

/**
 * The month on screen after an event. Answers come late and in any order: one never
 * replaces a newer one, or another month.
 */
export function nextBudgetMonth(now: BudgetMonth, event: BudgetMonthEvent): BudgetMonth {
  if (event.type === "fromServer") {
    const { budgetMonth, amounts, kept } = event
    if (budgetMonth === now.budgetMonth) {
      // What was asked for is still to come.
      return { ...now, ...amounts, startedFrom: amounts.budgets, order: kept ? outdated(now.order) : now.order }
    }
    // News since this month was asked for may not be in it.
    const { asked } = now.order
    const order = { asked, shown: now.openingSince ?? asked }
    return { ...startBudgetMonth(budgetMonth, amounts, kept), order: kept ? outdated(order) : order }
  }

  if (event.budgetMonth !== now.budgetMonth) return now

  switch (event.type) {
    case "news":
      return { ...now, order: askedFor(now.order, event.number) }
    case "asked":
      return { ...now, order: askedFor(now.order, event.number), error: "" }
    case "answered": {
      // Shown also when a newer one is due: waiting for that would keep the old amounts longer.
      const order = answered(now.order, event.number)
      return order ? { ...now, ...event.amounts, order } : now
    }
    case "failed":
      return isNewest(now.order, event.number) ? { ...now, error: event.error } : now
    case "saving":
      return { ...now, saving: true }
    case "saved":
      return { ...now, saving: false }
    case "openingAnother":
      return { ...now, openingSince: now.order.asked }
  }
}
