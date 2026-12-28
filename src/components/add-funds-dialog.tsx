"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { createClient } from "@/lib/supabase"
import { useCurrency } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import type { BudgetSummary } from "@/lib/types"
import { leftAfterChoices, leftOf, pickSource, planFunds, POOL, type FundsMonth, type FundsSource } from "@/lib/add-funds"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { CentsInput } from "@/components/ui/cents-input"

interface AddFundsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Money moved: load the month again. */
  onMoved: () => void
  /** The category that gets the money. */
  dest: BudgetSummary | null
  month: FundsMonth
  householdId: string
  budgetMonth: string
}

export function AddFundsDialog({ open, onOpenChange, dest, ...form }: AddFundsDialogProps) {
  const [saving, setSaving] = useState(false)

  // Stays open while saving: the budget editor, opened before the answer, would hold
  // the old amounts.
  return (
    <Dialog open={open} onOpenChange={(value) => { if (!saving) onOpenChange(value) }}>
      <DialogContent className="max-w-md" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Add funds to {dest?.category_name}</DialogTitle>
        </DialogHeader>
        {/* Gone when the dialog closes, so each time it opens it starts afresh. */}
        {dest && (
          <AddFundsForm {...form} dest={dest} saving={saving} setSaving={setSaving} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

interface AddFundsFormProps extends Pick<AddFundsDialogProps, "month" | "householdId" | "budgetMonth" | "onMoved"> {
  dest: BudgetSummary
  saving: boolean
  setSaving: (saving: boolean) => void
  onDone: () => void
}

function AddFundsForm({ month, dest, householdId, budgetMonth, saving, setSaving, onMoved, onDone }: AddFundsFormProps) {
  const { format } = useCurrency()
  const fmt = (cents: number) => format(cents / 100)
  const left = leftOf(dest)

  // Fixed when it opens: what is left changes when only some of the money moved.
  const [choices] = useState(() => leftAfterChoices(left))
  const [goal, setGoal] = useState(choices[0])
  const [isOther, setIsOther] = useState(false)
  const [picked, setPicked] = useState([POOL])
  const [error, setError] = useState("")

  const plan = planFunds(month, dest, goal, picked)

  async function save() {
    setSaving(true)
    setError("")
    const supabase = createClient()
    const common = { p_household_id: householdId, p_budget_month: budgetMonth }
    let moved = false

    // One move per source. When one fails, the earlier ones hold: the reload shows
    // them, and the goal is still the same, so what is asked then is only the rest.
    for (const id of plan.picked) {
      const p_amount = plan.sources.find((s) => s.id === id)!.gives / 100
      const to = { ...common, p_category_id: dest.category_id!, p_amount }
      const { error: failed } =
        id !== POOL
          ? await supabase.rpc("rebalance_budget", {
              ...common, p_source_category_id: id, p_dest_category_id: dest.category_id!, p_amount,
            })
          : month.target
            ? await supabase.rpc("allocate_from_unallocated", to)
            : await supabase.rpc("top_up_budget", to)
      if (failed) {
        setError(getErrorMessage(failed))
        setSaving(false)
        if (moved) onMoved()
        return
      }
      moved = true
    }

    setSaving(false)
    onDone()
    onMoved()
  }

  return (
    <>
      <div className={`flex items-center justify-between rounded-md px-3 py-2 text-sm border ${left >= 0 ? "bg-secondary border-border" : "bg-[hsl(4,40%,96%)] border-[hsl(4,40%,80%)]"}`}>
        <span className="flex items-center gap-1.5 font-medium">
          {dest.category_icon && <span>{dest.category_icon}</span>}
          Left
        </span>
        <span>
          <span className={left >= 0 ? "text-muted-foreground" : "text-destructive"}>{fmt(left)}</span>
          <span className="text-muted-foreground"> → </span>
          <span className="font-semibold">{fmt(Math.max(goal, left))}</span>
        </span>
      </div>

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

      <div>
        <h3 className="text-xs font-medium text-muted-foreground mb-2">Take from</h3>
        <div className="space-y-1 max-h-[38dvh] overflow-y-auto">
          {plan.sources.map((source) => (
            <SourceButton
              key={source.id}
              source={source}
              poolName={month.target ? "Unallocated pool" : "New money"}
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

      <Button onClick={save} disabled={saving || plan.needed === 0 || plan.missing > 0}>
        {saving
          ? "Adding…"
          : plan.needed === 0
            ? "Nothing to add"
            : plan.missing > 0
              ? `${fmt(plan.missing)} missing, pick ${plan.picked.length > 0 ? "another" : "a"} source`
              : `Add ${fmt(plan.needed)}`}
      </Button>
    </>
  )
}

interface SourceButtonProps {
  source: FundsSource
  poolName: string
  fmt: (cents: number) => string
  disabled: boolean
  onClick: () => void
}

function SourceButton({ source: { budget, available, gives }, poolName, fmt, disabled, onClick }: SourceButtonProps) {
  const isPicked = gives > 0
  const look = isPicked
    ? "border-foreground bg-secondary"
    : `hover:bg-secondary ${budget ? "border-transparent" : "border-dashed border-muted-foreground/30"}`
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={isPicked}
      className={`w-full h-11 flex items-center justify-between gap-2 px-3 rounded-md border text-left text-sm ${look}`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className="w-6 shrink-0 flex justify-center text-lg">
          {budget ? budget.category_icon : <Plus className="h-4 w-4 text-muted-foreground" />}
        </span>
        <span className="font-medium truncate">{budget ? budget.category_name : poolName}</span>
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
