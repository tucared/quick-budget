"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase"
import { fetchBudgetTemplate, type BudgetTemplate } from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import { toCents } from "@/lib/budget-utils"
import { BudgetAmounts } from "@/components/budget-amounts"
import { ViewHeader } from "@/components/view-header"
import { Button } from "@/components/ui/button"

interface EditTemplateViewProps {
  householdId: string
  onBack: () => void
}

/** Sets the budget template. It loads it itself, so that the form starts from the newest. */
export function EditTemplateView({ householdId, onBack }: EditTemplateViewProps) {
  const [template, setTemplate] = useState<BudgetTemplate | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    fetchBudgetTemplate(createClient(), householdId).then(({ data, error: failed }) => {
      if (data) setTemplate(data)
      else setError(getErrorMessage(failed))
    })
  }, [householdId])

  return (
    <>
      <ViewHeader title="Budget template" onBack={onBack} />
      {error && <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>}
      {template ? (
        <TemplateForm template={template} householdId={householdId} onBack={onBack} />
      ) : (
        !error && <p className="text-sm text-center py-8 text-muted-foreground">Loading…</p>
      )}
    </>
  )
}

function TemplateForm({ template, householdId, onBack }: EditTemplateViewProps & { template: BudgetTemplate }) {
  // Without one, 0 says nothing: the other member may have set one since.
  const [hadTarget] = useState(template.targetAmount !== null)
  const [targetCents, setTargetCents] = useState(() => toCents(template.targetAmount))
  const [cents, setCents] = useState<Record<string, number>>(() =>
    Object.fromEntries(template.categories.map((c) => [c.id, toCents(c.template_amount)]))
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  async function save() {
    setSaving(true)
    setError("")
    const { error: failed } = await createClient().rpc("save_budget_template", {
      p_household_id: householdId,
      p_amounts: template.categories.map((c) => ({ category_id: c.id, amount: cents[c.id] / 100 })),
      ...(targetCents > 0 ? { p_target_amount: targetCents / 100 } : { p_clear_target: hadTarget }),
    })
    if (failed) {
      setError(getErrorMessage(failed))
      setSaving(false)
    } else onBack()
  }

  return (
    <div className="space-y-6">
      {error && <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>}

      <BudgetAmounts
        shared={template.categories}
        allowances={[]}
        cents={cents}
        targetCents={targetCents}
        onCentsChange={(id, value) => setCents((prev) => ({ ...prev, [id]: value }))}
        onTargetChange={setTargetCents}
      >
        <Button className="w-full h-11 text-base font-semibold" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save template"}
        </Button>
      </BudgetAmounts>
    </div>
  )
}
