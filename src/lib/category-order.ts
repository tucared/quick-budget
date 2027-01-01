import type { BudgetSummary, Category } from "@/lib/types"

/** How many categories the expense form shows as tiles, beside "…": one row. */
const TILE_COUNT = 4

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

/** How many shared categories get a tile: one less when the member's own allowance takes one. */
export function sharedTileCount(categories: Category[], userId: string | undefined): number {
  return categories.some((c) => isOwnedBy(c.owner_id, userId)) ? TILE_COUNT - 1 : TILE_COUNT
}

/**
 * The categories on the tiles: the first shared ones and the member's own allowance.
 * With too few shared ones, the other allowances fill the row. Takes them ordered.
 */
export function tileCategories(ordered: Category[], userId: string | undefined): Category[] {
  const shared = ordered.filter((c) => !c.exclude_from_budget_total)
  const allowances = ordered.filter((c) => c.exclude_from_budget_total)
  return [...shared.slice(0, sharedTileCount(ordered, userId)), ...allowances].slice(0, TILE_COUNT)
}
