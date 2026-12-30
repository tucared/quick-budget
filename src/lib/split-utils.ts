import type { Category, Expense, ExpenseListItem, ExpenseWithDetails, SplitGroup } from "./types"
import { isSplitGroup } from "./types"

export const isSplitGroupItem = isSplitGroup

// Round to 2 decimals (cents). Amounts written to the DECIMAL amount /
// converted_amount columns must go through this so the client convention
// matches the server-side sync path (src/lib/tricount/sync-plan.ts).
export function round2(value: number): number {
  return +value.toFixed(2)
}

// Cap-with-overflow derivation. Given the selected category's cap
// configuration and the entered amount + exchange rate, returns whether the
// expense exceeds the configured cap and — if so — the exact original- and
// base-currency amounts that should be written to the primary (capped) and
// overflow sibling rows. The `exchangeRate` passed in is the cross-rate from the
// input currency into the household's base currency (1 when the input *is* the
// base currency), and `cap_amount` is base-currency-denominated. The overflow's
// target category is picked at log time in the UI; this function only does the
// math.
//
// Invariants on the returned values when exceedsCap is true:
//   - primaryBase === capBase (no rounding loss on the budget side)
//   - primaryOriginal + overflowOriginal === amountOriginal (input sum preserved)
//   - exchange_rate is unchanged; both siblings use the same rate
//
// Pure / no side effects. planExpense (expense-plan.ts) decides when it applies.
export interface CapDerivation {
  exceedsCap: boolean
  capBase: number
  primaryOriginal: number
  primaryBase: number
  overflowOriginal: number
  overflowBase: number
}

type CapConfigInput = Pick<Category, "cap_amount" | "exclude_from_budget_total">

const EMPTY_DERIVATION: CapDerivation = {
  exceedsCap: false,
  capBase: 0,
  primaryOriginal: 0,
  primaryBase: 0,
  overflowOriginal: 0,
  overflowBase: 0,
}

export function deriveCapState(
  category: CapConfigInput | null | undefined,
  amountOriginal: number,
  exchangeRate: number,
): CapDerivation {
  if (!category) return EMPTY_DERIVATION
  if (category.exclude_from_budget_total) return EMPTY_DERIVATION
  if (category.cap_amount == null) return EMPTY_DERIVATION
  if (!Number.isFinite(amountOriginal) || amountOriginal <= 0) return EMPTY_DERIVATION
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) return EMPTY_DERIVATION

  const capBase = Number(category.cap_amount)
  const totalBase = amountOriginal * exchangeRate

  if (totalBase <= capBase) {
    return { ...EMPTY_DERIVATION, capBase }
  }

  const overflowBase = round2(totalBase - capBase)
  const primaryOriginal =
    exchangeRate === 1 ? capBase : round2(capBase / exchangeRate)
  const overflowOriginal = round2(amountOriginal - primaryOriginal)

  // A total that exceeds the cap by less than half a cent — in the base
  // currency or, for foreign-currency inputs, in the original currency —
  // rounds one overflow side to 0.00, which the DB CHECK (amount <> 0) would
  // reject with a cryptic error. Treat it as not exceeding the cap instead: no
  // split.
  if (overflowBase < 0.01 || overflowOriginal < 0.01) {
    return { ...EMPTY_DERIVATION, capBase }
  }

  return {
    exceedsCap: true,
    capBase,
    primaryOriginal,
    primaryBase: capBase,
    overflowOriginal,
    overflowBase,
  }
}

// Collapse adjacent sibling expense rows (same split_group_id) into a single
// SplitGroup item, preserving the original order. Rows without a
// split_group_id pass through unchanged. An orphan sibling (only one row in
// the page for a given group) also passes through as a plain expense — the
// missing other half lives on a different page or is data debt. An
// over-populated group (3+ rows — data debt the app's two-sibling invariant
// doesn't expect) emits the first two as the SplitGroup and passes the extras
// through as plain expenses, so no row that counts in totals is hidden.
export function groupSplitSiblings(expenses: ExpenseWithDetails[]): ExpenseListItem[] {
  const buckets = new Map<string, ExpenseWithDetails[]>()
  for (const exp of expenses) {
    if (exp.split_group_id) {
      const arr = buckets.get(exp.split_group_id) ?? []
      arr.push(exp)
      buckets.set(exp.split_group_id, arr)
    }
  }

  const emitted = new Set<string>()
  const out: ExpenseListItem[] = []
  for (const exp of expenses) {
    if (exp.split_group_id) {
      const siblings = buckets.get(exp.split_group_id)!
      if (siblings.length >= 2) {
        // 3rd+ row of an over-populated group: pass through at its original
        // position instead of silently dropping it.
        if (siblings.indexOf(exp) >= 2) {
          out.push(exp)
          continue
        }
        if (emitted.has(exp.split_group_id)) continue
        const group: SplitGroup = {
          splitGroupId: exp.split_group_id,
          siblings: [siblings[0], siblings[1]],
        }
        out.push(group)
        emitted.add(exp.split_group_id)
        continue
      }
    }
    out.push(exp)
  }
  return out
}

// Classify the two siblings of a split into a "primary" (capped category) and
// "overflow" (allowance) row. Used by the list display and the edit view so the
// shared category and the personal-allowance overflow are always rendered in
// a predictable order. The flags cover active categories only, so one known half
// also tells what the other is. Falls back to the larger amount when both are
// unknown or share the same exclude_from_budget_total flag.
//
// Structurally typed so callers can pass either `Expense` or
// `ExpenseWithDetails` — only `category_id` and `converted_amount` are read.
type PartitionableRow = Pick<ExpenseWithDetails, "category_id" | "converted_amount">

export function partitionSplitSiblings<T extends PartitionableRow>(
  group: { siblings: readonly [T, T] },
  categoryExcludeFlags: Map<string, boolean>,
): { primary: T; overflow: T } {
  const [a, b] = group.siblings
  const aKnown = categoryExcludeFlags.get(a.category_id)
  const bKnown = categoryExcludeFlags.get(b.category_id)
  const aExcludes = aKnown ?? bKnown === false
  const bExcludes = bKnown ?? aKnown === false

  if (aExcludes !== bExcludes) {
    return aExcludes ? { primary: b, overflow: a } : { primary: a, overflow: b }
  }
  return Number(a.converted_amount) >= Number(b.converted_amount)
    ? { primary: a, overflow: b }
    : { primary: b, overflow: a }
}

/**
 * The rows of one expense among those at hand: two for a split. Null when it isn't
 * among them, or only one half of it is: a search by category finds only one, and a
 * page can end between them. Never edit half a split.
 */
export function wholeExpense<T extends Pick<Expense, "id" | "split_group_id">>(id: string, rows: T[]): T[] | null {
  const row = rows.find((r) => r.id === id)
  if (!row) return null
  if (!row.split_group_id) return [row]
  const halves = rows.filter((r) => r.split_group_id === row.split_group_id)
  return halves.length >= 2 ? halves.slice(0, 2) : null
}
