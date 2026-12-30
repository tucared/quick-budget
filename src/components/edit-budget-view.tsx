"use client"

import { useState } from "react"
import { format } from "date-fns"
import { createClient } from "@/lib/supabase"
import { parseLocalDate } from "@/lib/date-utils"
import { useCurrency } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import { toCents } from "@/lib/budget-utils"
import type { Category, BudgetSummary, MonthlyBudgetTarget } from "@/lib/types"
import { ViewFooter } from "@/components/view-footer"
import { ViewHeader } from "@/components/view-header"
import { Button } from "@/components/ui/button"
import { CentsInput } from "@/components/ui/cents-input"

interface EditBudgetFormProps {
  categories: Category[]
  householdId: string
  budgetMonth: string // yyyy-MM-dd
  allocations: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  /** The amounts on the page are about to be old. */
  onSaving: () => void
  /** Load the month again, also after an error. */
  onSaved: () => void
  onBack: () => void
}

interface EditBudgetViewProps extends EditBudgetFormProps {
  /** Newer amounts are due. */
  stale: boolean
  /** They could not be loaded: the page says so. */
  failed: boolean
}

/**
 * Sets the month's target and allocations. The form copies the amounts and its Save
 * writes them all, so it waits for the newest. Once it is there it stays: a reload
 * must not overwrite what is being typed.
 */
export function EditBudgetView({ stale, failed, ...form }: EditBudgetViewProps) {
  const [ready, setReady] = useState(!stale)
  if (!stale && !ready) setReady(true)

  return (
    <>
      <ViewHeader title={`Edit ${format(parseLocalDate(form.budgetMonth), "MMMM yyyy")}`} onBack={form.onBack} />
      {ready ? (
        <EditBudgetForm {...form} />
      ) : (
        !failed && <p className="text-sm text-center py-8 text-muted-foreground">Loading…</p>
      )}
    </>
  )
}

function EditBudgetForm({
  categories,
  householdId,
  budgetMonth,
  allocations,
  target,
  onSaving,
  onSaved,
  onBack,
}: EditBudgetFormProps) {
  const { format: formatAmount } = useCurrency()
  const fmt = (cents: number) => formatAmount(cents / 100)
  const [active] = useState(() => categories.filter((c) => c.is_active))
  // Without one, 0 says nothing: the other member may have set one since.
  const [hadTarget] = useState(!!target)
  const [targetCents, setTargetCents] = useState(() => toCents(target?.target_amount))
  const [cents, setCents] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      active.map((c) => [c.id, toCents(allocations.find((a) => a.category_id === c.id)?.allocated_amount)])
    )
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  const shared = active.filter((c) => !c.exclude_from_budget_total)
  const allowances = active.filter((c) => c.exclude_from_budget_total)
  const allocated = shared.reduce((sum, c) => sum + cents[c.id], 0)
  const unallocated = targetCents - allocated

  async function save() {
    setSaving(true)
    setError("")
    onSaving()
    const { error: failed } = await createClient().rpc("save_budget", {
      p_household_id: householdId,
      p_budget_month: budgetMonth,
      p_allocations: active.map((c) => ({ category_id: c.id, amount: cents[c.id] / 100 })),
      ...(targetCents > 0 ? { p_target_amount: targetCents / 100 } : { p_clear_target: hadTarget }),
    })
    onSaved()
    if (failed) {
      setError(getErrorMessage(failed))
      setSaving(false)
    } else onBack()
  }

  const categoryRow = (c: Category) => (
    <AmountRow
      key={c.id}
      icon={c.icon}
      name={c.name}
      value={cents[c.id]}
      onChange={(value) => setCents((prev) => ({ ...prev, [c.id]: value }))}
    />
  )

  return (
    <div className="space-y-6">
      {error && <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>}

      {shared.length > 0 && (
        <>
          <AmountRow name="Monthly target" value={targetCents} onChange={setTargetCents} />
          <div>
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Categories</h3>
            <div className="space-y-2">{shared.map(categoryRow)}</div>
          </div>
        </>
      )}

      {allowances.length > 0 && (
        <div>
          <h3 className="text-xs font-medium text-muted-foreground mb-2">Allowances</h3>
          <div className="space-y-2">{allowances.map(categoryRow)}</div>
        </div>
      )}

      <ViewFooter>
        {shared.length > 0 && (
          <div className="flex justify-between text-sm mb-2 px-1">
            <span className="text-muted-foreground">
              {targetCents === 0 ? "Allocated" : unallocated < 0 ? "Over the target by" : "Unallocated"}
            </span>
            <span className={`font-semibold ${targetCents > 0 && unallocated < 0 ? "text-destructive" : ""}`}>
              {fmt(targetCents === 0 ? allocated : Math.abs(unallocated))}
            </span>
          </div>
        )}
        <Button className="w-full h-11 text-base font-semibold" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save budget"}
        </Button>
      </ViewFooter>
    </div>
  )
}

interface AmountRowProps {
  icon?: string
  name: string
  value: number
  onChange: (cents: number) => void
}

function AmountRow({ icon, name, value, onChange }: AmountRowProps) {
  return (
    <div className="h-12 flex items-center gap-2 pl-2.5 pr-1.5 rounded-md border bg-card">
      {icon && <span className="w-5 shrink-0 text-center text-base">{icon}</span>}
      <span className="text-sm font-medium truncate flex-1 min-w-0">{name}</span>
      <CentsInput value={value} onChange={onChange} label={name} className="w-28 shrink-0" />
    </div>
  )
}
