"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase"
import { fetchBudgetTemplate, type BudgetTemplate } from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import { toCents } from "@/lib/budget-utils"
import { useAmounts } from "@/lib/hooks/use-amounts"
import { BudgetAmounts } from "@/components/budget-amounts"
import { FormError } from "@/components/form-error"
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
      <FormError>{error}</FormError>
      {template ? (
        <TemplateForm template={template} householdId={householdId} onBack={onBack} />
      ) : (
        !error && <p className="text-sm text-center py-8 text-muted-foreground">Loading…</p>
      )}
    </>
  )
}

function TemplateForm({ template, householdId, onBack }: EditTemplateViewProps & { template: BudgetTemplate }) {
  const router = useRouter()
  const amounts = useAmounts(() => ({
    targetCents: toCents(template.targetAmount),
    cents: Object.fromEntries(template.categories.map((c) => [c.id, toCents(c.template_amount)])),
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  async function save() {
    setSaving(true)
    setError("")
    const changes = amounts.changes()
    const { error: failed } = await createClient().rpc("save_budget_template", {
      p_household_id: householdId,
      p_amounts: changes.amounts,
      ...changes.target,
    })
    if (failed) {
      setError(getErrorMessage(failed))
      setSaving(false)
    } else {
      // Drops the pages Next kept: the budget page holds the template.
      router.refresh()
      onBack()
    }
  }

  return (
    <div className="space-y-6">
      <FormError>{error}</FormError>

      <BudgetAmounts shared={template.categories} allowances={[]} amounts={amounts}>
        <Button className="w-full h-11 text-base font-semibold" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save template"}
        </Button>
      </BudgetAmounts>
    </div>
  )
}
