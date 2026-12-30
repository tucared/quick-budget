import { useEffect, useState } from "react"
import { fetchBudgetAndAllowanceSummary } from "@/lib/client/data"
import { createClient } from "@/lib/supabase"
import type { BudgetSummary } from "@/lib/types"

/**
 * The budget summary of every category in a month, so that picking one shows its
 * budget without a request. A month that was loaded before is shown at once and
 * loaded again behind it, whenever a dependency changes. Undefined until a month's
 * first answer.
 */
export function useMonthBudgets(
  householdId: string | undefined,
  month: string,
  initial: { month: string; rows: BudgetSummary[] } | null,
  ...reloadOn: unknown[]
): BudgetSummary[] | undefined {
  const [months, setMonths] = useState<Record<string, BudgetSummary[]>>(() =>
    initial ? { [initial.month]: initial.rows } : {}
  )

  useEffect(() => {
    if (!householdId) return
    let cancelled = false
    fetchBudgetAndAllowanceSummary(createClient(), householdId, month).then(({ data, error }) => {
      // A newer request is under way.
      if (cancelled) return
      if (error) console.error("Error loading budgets:", error)
      setMonths((loaded) => {
        if (data) return { ...loaded, [month]: [...data.budgets, ...data.allowances] }
        // Keep what there is. With nothing, stop showing that it is loading.
        return loaded[month] ? loaded : { ...loaded, [month]: [] }
      })
    })
    return () => { cancelled = true }
  }, [householdId, month, ...reloadOn]) // eslint-disable-line react-hooks/exhaustive-deps

  return months[month]
}
