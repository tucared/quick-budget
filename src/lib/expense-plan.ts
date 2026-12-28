import { convert, minus, sum, toCents, ZERO, type Cents } from "./money"
import { partitionSplitSiblings } from "./split-utils"
import type { Category, Expense } from "./types"

/** What the person entered, as far as it decides the amounts. */
export interface ExpenseEntry {
  /** Without a sign, as the amount input gives it. 0 while it is empty. */
  amount: Cents
  currency: string
  categoryId: string
  applyCap: boolean
  /** The allowance picked for the overflow, now or for the last split. */
  overflowCategoryId: string | null
}

/** One row to write. */
export interface ExpensePart {
  categoryId: string
  /** In the currency it was entered in. */
  amount: Cents
  /** In the base currency. */
  converted: Cents
}

export interface ExpensePlan {
  /**
   * One part, or for a split two, the capped one first. Empty as long as the
   * amount, category or exchange rate is missing.
   */
  parts: ExpensePart[]
  /** What an allowance pays above the cap, or would when Cap were on. Null when there is nothing above it. */
  overflow: Cents | null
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
 * What the cap choice becomes when the person picks a category while editing:
 * on, or what it was on opening when they come back to the opened one.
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
  const total = sum(rows.map((row) => toCents(row.amount)))
  return {
    rows,
    entry: {
      amount: total < 0 ? minus(ZERO, total) : total,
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
 * currency, category, exchange rate and cap choice are what they were, even if the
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

  if (entry.amount <= 0 || !entry.categoryId || exchangeRate === null) {
    return { parts: [], overflow: null, overflowCategoryId }
  }

  // The forms can't show or enter a sign, so a refund keeps the one it has. No cap
  // applies to it.
  const isRefund = opened !== undefined && Number(opened.rows[0].amount) < 0
  const amount = isRefund ? minus(ZERO, entry.amount) : entry.amount

  const stored = opened && isUntouched(entry, exchangeRate, opened) ? opened.rows.map(toPart) : null

  let split: ExpensePart[] | null = null
  if (stored?.length === 2 && overflowCategoryId) {
    split = [stored[0], { ...stored[1], categoryId: overflowCategoryId }]
  } else if (overflowCategoryId && !isRefund) {
    const category = categories.find((c) => c.id === entry.categoryId)
    split = splitAtCap(category, amount, exchangeRate, overflowCategoryId)
  }

  const overflow = split && split[1].converted
  if (split && entry.applyCap) return { parts: split, overflow, overflowCategoryId }
  const single =
    stored?.length === 1
      ? stored
      : [{ categoryId: entry.categoryId, amount, converted: convert(amount, exchangeRate) }]
  return { parts: single, overflow, overflowCategoryId }
}

/**
 * The cap in the capped category and the rest in an allowance, or null when there
 * is nothing above the cap. The cap is in the base currency; the two amounts add up
 * to what was entered. A rest that is no whole cent in either currency is no rest:
 * the database refuses an expense of 0.
 */
function splitAtCap(
  category: PlanCategory | undefined,
  amount: Cents,
  exchangeRate: number,
  overflowCategoryId: string,
): ExpensePart[] | null {
  if (!category || category.exclude_from_budget_total || category.cap_amount === null) return null
  const cap = toCents(category.cap_amount)
  const capOriginal = convert(cap, 1 / exchangeRate)
  const overflow = {
    categoryId: overflowCategoryId,
    amount: minus(amount, capOriginal),
    converted: minus(convert(amount, exchangeRate), cap),
  }
  if (overflow.amount <= 0 || overflow.converted <= 0) return null
  return [{ categoryId: category.id, amount: capOriginal, converted: cap }, overflow]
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
    categoryId: row.category_id,
    amount: toCents(row.amount),
    converted: toCents(row.converted_amount),
  }
}
