import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { cents, minus, smallest, sum, type Cents } from "@/lib/money"

/** The unallocated pool, or in a month without a target new money. */
export const POOL = "pool"

/** Where money for a category can come from. */
export interface MoneySource {
  /** A category's id, or POOL. */
  id: string
  name: string
  /** What it can give. Null for new money: as much as is asked. */
  available: Cents | null
}

export interface MoneyPlan {
  /** In the order they were picked. Sources that give nothing are left out. */
  takes: { id: string; amount: Cents }[]
  /** What the picked sources can't give. */
  missing: Cents
  /** What has to move for the goal: 0 when that much is left already. */
  needed: Cents
}

export function moneySources(month: BudgetMonth, category: CategoryBudget): MoneySource[] {
  const categories = [...month.shared, ...month.allowances]
    .filter((c) => c.id !== category.id)
    .map((c) => ({
      id: c.id,
      name: c.name,
      // With a refund more is left than was allocated, and only the allocation can move.
      available: smallest(c.left, c.allocated, ...targetLimit(month, category, c)),
    }))
    .filter((source) => source.available > 0)

  if (month.pool === null) return [{ id: POOL, name: "New money", available: null }, ...categories]
  if (month.pool <= 0) return categories
  return [{ id: POOL, name: "Unallocated", available: month.pool }, ...categories]
}

/** Money for an allowance takes its part of the target along, and a target can't go below 0. */
function targetLimit(month: BudgetMonth, to: CategoryBudget, from: CategoryBudget): Cents[] {
  return month.pool !== null && to.isAllowance && !from.isAllowance ? [month.planned] : []
}

/** What to offer as the amount left after: 0 to cover an overspent category, then round steps up. */
export function leftAfterChoices(left: Cents): Cents[] {
  const step = 50_00
  const first = left < 0 ? 0 : (Math.floor(left / step) + 1) * step
  return [first, first + step, first + 2 * step].map(cents)
}

/** Takes what the goal needs from the picked sources: all the first can give, then the next. */
export function planMoney(category: CategoryBudget, goal: Cents, sources: MoneySource[], picked: string[]): MoneyPlan {
  const needed = cents(Math.max(goal - category.left, 0))
  let missing = needed
  const takes: MoneyPlan["takes"] = []
  for (const id of picked) {
    const source = sources.find((s) => s.id === id)
    if (!source) continue
    const amount = source.available === null ? missing : smallest(missing, source.available)
    if (amount <= 0) continue
    takes.push({ id, amount })
    missing = minus(missing, amount)
  }
  return { takes, missing, needed }
}

/**
 * The picked sources after tapping one. A picked one goes. Another is added after
 * the others while money is missing, and replaces them when they are enough.
 */
export function pickSource({ takes, missing }: MoneyPlan, id: string): string[] {
  const picked = takes.map((take) => take.id)
  if (picked.includes(id)) return picked.filter((p) => p !== id)
  return missing > 0 ? [...picked, id] : [id]
}

/** What a source has left when the plan is carried out. Null for new money. */
export function availableAfter(source: MoneySource, plan: MoneyPlan): Cents | null {
  if (source.available === null) return null
  return minus(source.available, sum(plan.takes.filter((t) => t.id === source.id).map((t) => t.amount)))
}
