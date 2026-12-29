import type { BudgetSummary } from "@/lib/types"

/** The unallocated pool, as a source. */
export const UNALLOCATED = "unallocated"
/** Money that comes from nowhere in the app: it raises the total. */
export const NEW_MONEY = "new-money"

export interface FundsMonth {
  /** The shared categories. */
  budgets: BudgetSummary[]
  /** The unallocated pool, in the currency. Null in a month without a target. */
  unallocated: number | null
}

/** All amounts are in whole cents. */
export interface FundsSource {
  /** A category's id, UNALLOCATED or NEW_MONEY. */
  id: string
  /** Null when it isn't a category. */
  budget: BudgetSummary | null
  /** Null for new money: as much as is asked. */
  available: number | null
  /** What it gives in this plan: 0 when it isn't picked, or not needed. */
  gives: number
}

export interface FundsPlan {
  /** All that can be picked: first what isn't a category, then the categories with most left. */
  sources: FundsSource[]
  /** The ids of those that give something, in the order they were picked. */
  picked: string[]
  /** What has to move for the goal: 0 when that much is left already. */
  needed: number
  /** What the picked sources can't give. */
  missing: number
}

const toCents = (amount: number | null) => Math.round(Number(amount) * 100)

export const leftOf = (budget: BudgetSummary) => toCents(budget.remaining_amount)

/** What to offer as the amount left after: 0 to cover an overspent category, then round steps up. */
export function leftAfterChoices(left: number): number[] {
  const step = 50_00
  const first = left < 0 ? 0 : (Math.floor(left / step) + 1) * step
  return [first, first + step, first + 2 * step]
}

/**
 * Raises a category to a goal, the amount left after, from the picked sources: the
 * first gives all it can before the next. A plan that misses nothing is one the
 * database accepts.
 */
export function planFunds(month: FundsMonth, dest: BudgetSummary, goal: number, picked: string[]): FundsPlan {
  const offered = offeredSources(month, dest)
  const needed = Math.max(goal - leftOf(dest), 0)

  const gives = new Map<string, number>()
  let missing = needed
  for (const id of picked) {
    const source = offered.find((s) => s.id === id)
    if (!source || missing === 0) continue
    const amount = Math.min(missing, source.available ?? missing)
    gives.set(id, amount)
    missing -= amount
  }

  return {
    sources: offered.map((source) => ({ ...source, gives: gives.get(source.id) ?? 0 })),
    picked: [...gives.keys()],
    needed,
    missing,
  }
}

function offeredSources({ budgets, unallocated }: FundsMonth, dest: BudgetSummary) {
  const newMoney = { id: NEW_MONEY, budget: null, available: null }
  // An allowance stands on its own: nothing moves between it and another category.
  if (dest.exclude_from_budget_total) return [newMoney]

  const pool = { id: UNALLOCATED, budget: null, available: toCents(unallocated) }
  const categories = budgets
    .filter((b) => b.category_id !== dest.category_id)
    // After a refund more is left than was allocated, and only the allocation can move.
    .map((b) => ({ id: b.category_id!, budget: b, available: Math.min(leftOf(b), toCents(b.allocated_amount)) }))
    .sort((a, b) => b.available - a.available)
  return [unallocated === null ? newMoney : pool, ...categories].filter((s) => s.available === null || s.available > 0)
}

/**
 * The picked sources after tapping one. A picked one goes. Another is added after
 * the others while money is missing, and replaces them when they are enough.
 */
export function pickSource({ picked, missing }: FundsPlan, id: string): string[] {
  if (picked.includes(id)) return picked.filter((p) => p !== id)
  return missing > 0 ? [...picked, id] : [id]
}
