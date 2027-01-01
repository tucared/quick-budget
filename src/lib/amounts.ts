/** A monthly target and an amount per category, in cents: a month's budget, or the budget template. */
export interface AmountValues {
  /** 0 is no target. */
  targetCents: number
  /** By category id. */
  cents: Record<string, number>
}

/** As save_budget and save_budget_template take them. */
export interface AmountChanges {
  amounts: { category_id: string; amount: number }[]
  /** Empty leaves the target as it is. */
  target: { p_target_amount?: number; p_clear_target?: true }
}

/** Only what was changed: the rest stays as the other member may have set it since. */
export function changedAmounts(from: AmountValues, to: AmountValues): AmountChanges {
  return {
    amounts: Object.keys(to.cents)
      .filter((id) => to.cents[id] !== from.cents[id])
      .map((id) => ({ category_id: id, amount: to.cents[id] / 100 })),
    target:
      to.targetCents === from.targetCents
        ? {}
        : to.targetCents > 0
          ? { p_target_amount: to.targetCents / 100 }
          : { p_clear_target: true },
  }
}
