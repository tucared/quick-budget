import type { BudgetSummary, Category } from "@/lib/types"

interface Place {
  isAllowance: boolean
  isOwn: boolean
  position: number | null
  name: string
}

/** Shared categories in the category order, then the member's own allowance, then the others. */
function comparePlaces(a: Place, b: Place): number {
  return (
    Number(a.isAllowance) - Number(b.isAllowance) ||
    Number(b.isOwn) - Number(a.isOwn) ||
    (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name)
  )
}

const isOwnedBy = (ownerId: string | null, userId: string | undefined) => !!ownerId && ownerId === userId

export function orderCategories(categories: Category[], userId: string | undefined): Category[] {
  const place = (c: Category): Place => ({
    isAllowance: c.exclude_from_budget_total,
    isOwn: isOwnedBy(c.owner_id, userId),
    position: c.position,
    name: c.name,
  })
  return categories.toSorted((a, b) => comparePlaces(place(a), place(b)))
}

/** The same order for the rows of a month. */
export function orderBudgets(rows: BudgetSummary[], userId: string | undefined): BudgetSummary[] {
  const place = (b: BudgetSummary): Place => ({
    isAllowance: b.exclude_from_budget_total,
    isOwn: isOwnedBy(b.category_owner_id, userId),
    position: b.category_position,
    name: b.category_name,
  })
  return rows.toSorted((a, b) => comparePlaces(place(a), place(b)))
}

export function ownAllowance(categories: Category[], userId: string | undefined): Category | undefined {
  return categories.find((c) => isOwnedBy(c.owner_id, userId))
}
