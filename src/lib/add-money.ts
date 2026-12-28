import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { cents, minus, smallest, ZERO, type Cents } from "@/lib/money"

/** The unallocated pool, or in a month without a target new money. */
export const POOL = "pool"

/** Where money for a category can come from. */
export interface MoneySource {
  /** A category's id, or POOL. */
  id: string
  name: string
  /** What it can give. Null for new money: as much as is asked. */
  available: Cents | null
  /** What it gives in this plan: 0 when it isn't picked, or not needed. */
  gives: Cents
  /** Its place among the picked ones, from 1. The first gives all it can before the next. */
  place: number | null
}

export interface MoneyPlan {
  sources: MoneySource[]
  /** What has to move for the goal: 0 when that much is left already. */
  needed: Cents
  /** What the picked sources can't give. */
  missing: Cents
}

/** What to offer as the amount left after: 0 to cover an overspent category, then round steps up. */
export function leftAfterChoices(left: Cents): Cents[] {
  const step = 50_00
  const first = left < 0 ? 0 : (Math.floor(left / step) + 1) * step
  return [first, first + step, first + 2 * step].map(cents)
}

/**
 * Raises a category to a goal, the amount left after, from the picked sources in the
 * order they were picked. A plan that misses nothing is one the database accepts.
 */
export function planMoney(month: BudgetMonth, category: CategoryBudget, goal: Cents, picked: string[]): MoneyPlan {
  const needed = cents(Math.max(goal - category.left, 0))
  // Money for an allowance takes its part of the target along, unless it comes from
  // another allowance, and a target can't go below 0.
  const lowersTarget = (id: string) =>
    month.pool !== null && category.isAllowance && !month.allowances.some((c) => c.id === id)
  let targetLeft = month.planned

  const offered = offeredSources(month, category)
  const given = new Map<string, Cents>()
  let missing = needed
  for (const id of picked) {
    const source = offered.find((s) => s.id === id)
    if (!source) continue
    const amount = smallest(missing, source.available ?? missing, lowersTarget(id) ? targetLeft : missing)
    if (amount <= 0) continue
    given.set(id, amount)
    missing = minus(missing, amount)
    if (lowersTarget(id)) targetLeft = minus(targetLeft, amount)
  }

  const order = [...given.keys()]
  const sources = offered.map((source) => ({
    ...source,
    gives: given.get(source.id) ?? ZERO,
    place: given.has(source.id) ? order.indexOf(source.id) + 1 : null,
  }))
  return { sources, needed, missing }
}

/** The pool first, then the categories in the household's order that have something to give. */
function offeredSources(month: BudgetMonth, category: CategoryBudget) {
  const categories = [...month.shared, ...month.allowances]
    .filter((c) => c.id !== category.id)
    // With a refund more is left than was allocated, and only the allocation can move.
    .map((c) => ({ id: c.id, name: c.name, available: smallest(c.left, c.allocated) }))
    .filter((source) => source.available > 0)

  if (month.pool === null) return [{ id: POOL, name: "New money", available: null }, ...categories]
  if (month.pool <= 0) return categories
  return [{ id: POOL, name: "Unallocated", available: month.pool }, ...categories]
}

/** The sources that give something, in their order. */
export function pickedSources(plan: MoneyPlan): MoneySource[] {
  return plan.sources.filter((s) => s.place !== null).toSorted((a, b) => a.place! - b.place!)
}

/**
 * The picked sources after tapping one. A picked one goes. Another is added after
 * the others while money is missing, and replaces them when they are enough.
 */
export function pickSource(plan: MoneyPlan, id: string): string[] {
  const picked = pickedSources(plan).map((source) => source.id)
  if (picked.includes(id)) return picked.filter((p) => p !== id)
  return plan.missing > 0 ? [...picked, id] : [id]
}
