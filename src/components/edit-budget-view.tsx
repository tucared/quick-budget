"use client"

import { useCallback, useEffect, useState } from "react"
import { format } from "date-fns"
import { LayoutTemplate } from "lucide-react"
import { createClient } from "@/lib/supabase"
import { fetchBudgetTemplate, type BudgetTemplate } from "@/lib/client/data"
import { parseLocalDate } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import { toCents } from "@/lib/budget-utils"
import type { Category, BudgetSummary, MonthlyBudgetTarget } from "@/lib/types"
import { useAmounts } from "@/lib/hooks/use-amounts"
import { BudgetAmounts } from "@/components/budget-amounts"
import { FormError } from "@/components/form-error"
import { ViewHeader } from "@/components/view-header"
import { Button } from "@/components/ui/button"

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

  if (ready) return <EditBudgetForm {...form} />

  return (
    <>
      <ViewHeader title={title(form.budgetMonth)} onBack={form.onBack} />
      {!failed && <p className="text-sm text-center py-8 text-muted-foreground">Loading…</p>}
    </>
  )
}

const title = (budgetMonth: string) => `Edit ${format(parseLocalDate(budgetMonth), "MMMM yyyy")}`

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
  // By name, as on the budget page and in the template.
  const [active] = useState(() => categories.filter((c) => c.is_active).sort((a, b) => a.name.localeCompare(b.name)))
  // Without one, 0 says nothing: the other member may have set one since.
  const [hadTarget] = useState(!!target)
  const amounts = useAmounts(() => ({
    targetCents: toCents(target?.target_amount),
    cents: Object.fromEntries(
      active.map((c) => [c.id, toCents(allocations.find((a) => a.category_id === c.id)?.allocated_amount)])
    ),
  }))
  const { targetCents, cents, setTargetCents, setCents } = amounts
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  // Loaded here, not with the page: it can have changed in Settings since.
  const [template, setTemplate] = useState<BudgetTemplate | null>(null)
  const [templateFailed, setTemplateFailed] = useState(false)
  const loadTemplate = useCallback(async () => {
    const { data } = await fetchBudgetTemplate(createClient(), householdId)
    setTemplate(data)
    setTemplateFailed(!data)
    return data
  }, [householdId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it sets state only once the answer is here
    loadTemplate()
  }, [loadTemplate])
  const hasTemplate = !!template && (!!template.targetAmount || template.categories.some((c) => c.template_amount))

  const shared = active.filter((c) => !c.exclude_from_budget_total)
  const allowances = active.filter((c) => c.exclude_from_budget_total)

  /** Replaces the target and the shared amounts. Allowances are not part of the template. */
  function fillFrom({ targetAmount, categories: templated }: BudgetTemplate) {
    setTargetCents(toCents(targetAmount))
    for (const c of shared) setCents(c.id, toCents(templated.find((t) => t.id === c.id)?.template_amount))
  }

  /** After a failed load, the button loads it again first. */
  async function fill() {
    const data = template ?? (await loadTemplate())
    if (data) fillFrom(data)
  }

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

  return (
    <div className="space-y-6">
      <ViewHeader title={title(budgetMonth)} onBack={onBack}>
        {(hasTemplate || templateFailed) && (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={fill}
            disabled={saving}
            aria-label="Fill from template"
          >
            <LayoutTemplate className="h-4 w-4 mr-1" />
            Template
          </Button>
        )}
      </ViewHeader>

      <FormError>{error || (templateFailed ? "Could not load the template. Tap Template to try again." : "")}</FormError>

      <BudgetAmounts shared={shared} allowances={allowances} amounts={amounts}>
        <Button className="w-full h-11 text-base font-semibold" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save budget"}
        </Button>
      </BudgetAmounts>
    </div>
  )
}
