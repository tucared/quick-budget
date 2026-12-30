"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { createClient } from "@/lib/supabase"
import { useCurrency } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import type { BudgetSummary } from "@/lib/types"
import {
  leftAfterChoices,
  leftOf,
  NEW_MONEY,
  pickSource,
  planFunds,
  UNALLOCATED,
  type FundsMonth,
  type FundsSource,
} from "@/lib/add-funds"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { ViewFooter } from "@/components/view-footer"
import { ViewHeader } from "@/components/view-header"
import { Button } from "@/components/ui/button"
import { CentsInput } from "@/components/ui/cents-input"

interface AddFundsViewProps {
  /** The category that gets the money. */
  dest: BudgetSummary
  month: FundsMonth
  householdId: string
  budgetMonth: string
  /** Newer amounts are due. Until then nothing moves: some of the money may have moved already. */
  stale: boolean
  /** They could not be loaded: the page says so. */
  failed: boolean
  /** Money is about to move: the amounts on the page are no longer the newest. */
  onSaving: () => void
  /** Load the month again: money moved, or at least some of it, or the last reload failed. */
  onSaved: () => void
  onBack: () => void
}

export function AddFundsView({
  dest,
  month,
  householdId,
  budgetMonth,
  stale,
  failed: reloadFailed,
  onSaving,
  onSaved,
  onBack,
}: AddFundsViewProps) {
  const { format, baseCurrency } = useCurrency()
  const fmt = (cents: number) => format(cents / 100)
  const left = leftOf(dest)

  // Fixed when it opens: what is left changes when only some of the money moved.
  const [choices] = useState(() => leftAfterChoices(left))
  const [goal, setGoal] = useState(choices[0])
  const [isOther, setIsOther] = useState(false)
  const [picked, setPicked] = useState([UNALLOCATED, NEW_MONEY])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  const plan = planFunds(month, dest, goal, picked)

  async function save() {
    setSaving(true)
    setError("")
    onSaving()
    const supabase = createClient()
    const common = { p_household_id: householdId, p_budget_month: budgetMonth }

    // One move per source. When one fails, the earlier ones hold: the reload shows
    // them, and the goal is still the same, so what is asked then is only the rest.
    for (const id of plan.picked) {
      const p_amount = plan.sources.find((s) => s.id === id)!.gives / 100
      const to = { ...common, p_category_id: dest.category_id!, p_amount }
      const { error: failed } =
        id === NEW_MONEY
          ? await supabase.rpc("top_up_budget", to)
          : id === UNALLOCATED
            ? await supabase.rpc("allocate_from_unallocated", to)
            : await supabase.rpc("rebalance_budget", {
                ...common, p_source_category_id: id, p_dest_category_id: dest.category_id!, p_amount,
              })
      if (failed) {
        setError(getErrorMessage(failed))
        setSaving(false)
        onSaved()
        return
      }
    }

    onSaved()
    onBack()
  }

  return (
    <>
      <ViewHeader title="Add funds" onBack={onBack} />

      <div className="space-y-6">
        <CategoryBudgetCard budget={dest} showHeader addedFunds={plan.needed / 100} baseCurrency={baseCurrency} />

        {error && <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>}

        <div>
          <h3 className="text-xs font-medium text-muted-foreground mb-2">Left after</h3>
          <div className="grid grid-cols-4 gap-2">
            {choices.map((choice) => {
              const isOn = !isOther && goal === choice
              return (
                <Button
                  key={choice}
                  variant={isOn ? "default" : "outline"}
                  className="px-2"
                  aria-pressed={isOn}
                  disabled={saving}
                  onClick={() => { setGoal(choice); setIsOther(false) }}
                >
                  {format(choice / 100, 0)}
                </Button>
              )
            })}
            <Button
              variant={isOther ? "default" : "outline"}
              className="px-2"
              aria-pressed={isOther}
              disabled={saving}
              onClick={() => { setGoal(0); setIsOther(true) }}
            >
              Other
            </Button>
          </div>
          {isOther && <CentsInput value={goal} onChange={setGoal} className="mt-2" autoFocus />}
        </div>

        {/* An allowance has nothing to choose from. */}
        {!dest.exclude_from_budget_total && (
          <div>
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Take from</h3>
            <div className="space-y-2">
              {plan.sources.map((source) => (
                <SourceButton
                  key={source.id}
                  source={source}
                  fmt={fmt}
                  disabled={saving}
                  onClick={() => setPicked(pickSource(plan, source.id))}
                />
              ))}
              {plan.sources.length === 0 && (
                <p className="text-sm text-muted-foreground py-4 text-center">No category has money left.</p>
              )}
            </div>
          </div>
        )}

        <ViewFooter>
          {reloadFailed && !saving ? (
            <Button className="w-full h-11 text-base font-semibold" onClick={onSaved}>Load the amounts again</Button>
          ) : (
            <Button
              className="w-full h-11 text-base font-semibold"
              onClick={save}
              disabled={saving || stale || plan.needed === 0 || plan.missing > 0}
            >
              {saving
                ? "Adding…"
                : plan.needed === 0
                  ? "Nothing to add"
                  : plan.missing > 0
                    ? `${fmt(plan.missing)} missing, pick ${plan.picked.length > 0 ? "another" : "a"} source`
                    : `Add ${fmt(plan.needed)}`}
            </Button>
          )}
        </ViewFooter>
      </div>
    </>
  )
}

interface SourceButtonProps {
  source: FundsSource
  fmt: (cents: number) => string
  disabled: boolean
  onClick: () => void
}

function SourceButton({ source: { id, budget, available, gives }, fmt, disabled, onClick }: SourceButtonProps) {
  const isPicked = gives > 0
  const look = isPicked
    ? "border-foreground bg-secondary"
    : `bg-card hover:bg-secondary ${budget ? "" : "border-dashed border-muted-foreground/40"}`
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={isPicked}
      className={`w-full h-11 flex items-center justify-between gap-2 px-2.5 rounded-md border text-left text-sm ${look}`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className="w-5 shrink-0 flex justify-center text-base">
          {budget ? budget.category_icon : <Plus className="h-4 w-4 text-muted-foreground" />}
        </span>
        <span className="font-medium truncate">{budget ? budget.category_name : id === UNALLOCATED ? "Unallocated pool" : "New money"}</span>
      </span>
      {available !== null && (
        <span className="shrink-0">
          {isPicked && <span className="text-muted-foreground">{fmt(available)} → </span>}
          <span className="font-medium">{fmt(available - gives)}</span>
        </span>
      )}
    </button>
  )
}
