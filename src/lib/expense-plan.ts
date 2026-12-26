import { deriveCapState, partitionSplitSiblings, round2 } from "./split-utils"
import type { Category, Expense } from "./types"

/** What the person entered, as far as it decides the amounts. */
export interface ExpenseEntry {
  /** Without a sign, as the amount input gives it. NaN while it is empty. */
  amount: number
  currency: string
  categoryId: string
  applyCap: boolean
  /** The allowance picked for the overflow, now or for the last split. */
  overflowCategoryId: string | null
}

/** One row to write. A type and not an interface, so it can be sent as Json. */
export type ExpensePart = {
  category_id: string
  amount: number
  converted_amount: number
}

export interface ExpensePlan {
  /**
   * One part, or for a split two, the capped one first. Empty as long as the
   * amount, category or exchange rate is missing.
   */
  parts: ExpensePart[]
  /** Whether ticking Cap gives a split, so whether the checkbox is shown. */
  canSplit: boolean
  /** Where the overflow goes: the picked allowance, or the first active one. */
  overflowCategoryId: string | null
}

/** An expense as it was when the person opened it to edit. */
export interface OpenedExpense {
  /** The stored rows, the capped one first. */
  rows: Expense[]
  /** What the form starts from. */
  entry: ExpenseEntry
}

/**
 * What the Cap checkbox becomes when the person picks a category while editing:
 * ticked, or what it was on opening when they come back to the opened one.
 */
export function capAfterPicking(categoryId: string, opened: OpenedExpense): boolean {
  return categoryId === opened.entry.categoryId ? opened.entry.applyCap : true
}

type PlanCategory = Pick<Category, "id" | "exclude_from_budget_total" | "cap_amount">

export function openExpense(siblings: Expense[], categories: PlanCategory[]): OpenedExpense {
  let rows = siblings
  if (siblings.length === 2) {
    const flags = new Map(categories.map((c) => [c.id, c.exclude_from_budget_total]))
    const { primary, overflow } = partitionSplitSiblings({ siblings: [siblings[0], siblings[1]] }, flags)
    rows = [primary, overflow]
  }
  return {
    rows,
    entry: {
      amount: Math.abs(round2(rows.reduce((sum, row) => sum + Number(row.amount), 0))),
      currency: rows[0].currency,
      categoryId: rows[0].category_id,
      applyCap: rows.length === 2,
      overflowCategoryId: rows[1]?.category_id ?? null,
    },
  }
}

/**
 * Turns an entry into the one or two expenses to write. The preview and the
 * save both use it, so both follow the same rules.
 *
 * An opened expense keeps its amounts exactly as stored while its amount,
 * currency, category, exchange rate and Cap box are what they were, even if the
 * category's cap changed since: another allowance only moves the overflow.
 * Otherwise today's cap decides. `categories` holds the active ones only.
 */
export function planExpense(
  entry: ExpenseEntry,
  exchangeRate: number | null,
  categories: PlanCategory[],
  opened?: OpenedExpense,
): ExpensePlan {
  const allowances = categories.filter((c) => c.exclude_from_budget_total)
  // The overflow of an opened split may stay in an allowance deactivated since.
  const isPickable =
    entry.overflowCategoryId !== null &&
    [opened?.entry.overflowCategoryId, ...allowances.map((c) => c.id)].includes(entry.overflowCategoryId)
  const overflowCategoryId = isPickable ? entry.overflowCategoryId : (allowances[0]?.id ?? null)

  if (!(entry.amount > 0) || !entry.categoryId || exchangeRate === null) {
    return { parts: [], canSplit: false, overflowCategoryId }
  }

  // The forms can't show or enter a sign, so a refund keeps the one it has. No
  // cap applies to it: deriveCapState never splits a negative amount.
  const isRefund = opened !== undefined && Number(opened.rows[0].amount) < 0
  const amount = isRefund ? -entry.amount : entry.amount

  const stored = opened && isUntouched(entry, exchangeRate, opened) ? opened.rows.map(toPart) : null

  let split: ExpensePart[] | null = null
  if (stored?.length === 2 && overflowCategoryId) {
    split = [stored[0], { ...stored[1], category_id: overflowCategoryId }]
  } else if (overflowCategoryId) {
    const category = categories.find((c) => c.id === entry.categoryId)
    const cap = deriveCapState(category, amount, exchangeRate)
    if (cap.exceedsCap) {
      split = [
        { category_id: entry.categoryId, amount: cap.primaryOriginal, converted_amount: cap.primaryBase },
        { category_id: overflowCategoryId, amount: cap.overflowOriginal, converted_amount: cap.overflowBase },
      ]
    }
  }

  if (split && entry.applyCap) return { parts: split, canSplit: true, overflowCategoryId }
  const single =
    stored?.length === 1
      ? stored
      : [{ category_id: entry.categoryId, amount, converted_amount: round2(amount * exchangeRate) }]
  return { parts: single, canSplit: split !== null, overflowCategoryId }
}

function isUntouched(entry: ExpenseEntry, exchangeRate: number, { rows, entry: before }: OpenedExpense) {
  return (
    entry.amount === before.amount &&
    entry.currency === before.currency &&
    entry.categoryId === before.categoryId &&
    // Compared as the exchange_rate column stores it: DECIMAL(12, 6).
    exchangeRate.toFixed(6) === Number(rows[0].exchange_rate).toFixed(6)
  )
}

function toPart(row: Expense): ExpensePart {
  return {
    category_id: row.category_id,
    amount: Number(row.amount),
    converted_amount: Number(row.converted_amount),
  }
}
