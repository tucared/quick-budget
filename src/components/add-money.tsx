"use client"

import { useState } from "react"
import { AmountInput } from "@/components/ui/amount-input"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Choice, Field, Panel } from "@/components/ui/panel"
import { Row, SectionLabel, TONE_TEXT } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import { availableAfter, leftAfterChoices, moneySources, pickSource, planMoney, POOL } from "@/lib/add-money"
import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { addMoney } from "@/lib/client/data"
import { useUser } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import { formatChoice, formatExact, ZERO, type Cents } from "@/lib/money"
import { createClient } from "@/lib/supabase"
import { cn } from "@/lib/utils"

interface AddMoneyProps {
  category: CategoryBudget
  month: BudgetMonth
  onBack: () => void
  onClose: () => void
  onAdded: () => void
}

/**
 * Raises a category to a chosen amount left, from one or more sources. The person
 * picks where it should end; what that takes is worked out in lib/add-money.ts.
 */
export function AddMoney({ category, month, onBack, onClose, onAdded }: AddMoneyProps) {
  const { user } = useUser()
  // Kept from opening: a reload must not change what is offered while choosing.
  const [choices] = useState(() => leftAfterChoices(category.left))
  const [chosen, setChosen] = useState<Cents | null>(choices[0])
  const [typed, setTyped] = useState<Cents>(ZERO)
  const [picked, setPicked] = useState<string[]>([POOL])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const goal = chosen ?? typed
  const sources = moneySources(month, category)
  const plan = planMoney(category, goal, sources, picked)

  async function save() {
    if (!user) return
    setSaving(true)
    setError("")
    const { error: failed } = await addMoney(
      createClient(),
      { householdId: user.householdId, budgetMonth: month.budgetMonth, categoryId: category.id },
      plan.takes
    )
    setSaving(false)
    if (failed) setError(getErrorMessage(failed))
    else onAdded()
  }

  const action =
    plan.needed === 0
      ? "Nothing to add"
      : plan.missing > 0
        ? `${formatExact(plan.missing)} missing, pick ${plan.takes.length > 0 ? "another" : "a"} source`
        : `Add ${formatExact(plan.needed)}`

  return (
    <Sheet
      open
      // Stays open while saving: reopened before the answer, it would hold the old amounts.
      onOpenChange={(open) => !open && !saving && onClose()}
      onBack={saving ? undefined : onBack}
      title={`Add money to ${category.name}`}
      footer={
        <Button onClick={save} disabled={saving || plan.needed === 0 || plan.missing > 0}>
          {saving ? "Adding…" : action}
        </Button>
      }
    >
      <div className="flex items-end justify-between pt-2 pb-4">
        <div className="text-xs text-muted-foreground">
          Left now
          <div className={cn("mt-1 text-big", category.left < 0 && TONE_TEXT.over)}>{formatExact(category.left)}</div>
        </div>
        <span aria-hidden className="pb-2 text-muted-foreground">→</span>
        <div className="text-right text-xs text-muted-foreground">
          Left after
          <div className="mt-1 text-big text-foreground">{formatChoice(goal)}</div>
        </div>
      </div>
      <Panel role="group" aria-label="Left after" className="mb-6 grid-cols-4">
        {choices.map((choice) => (
          <Choice key={choice} on={chosen === choice} onClick={() => setChosen(choice)}>
            {formatChoice(choice)}
          </Choice>
        ))}
        {chosen === null ? (
          <Field>
            <AmountInput autoFocus value={typed} onChange={setTyped} label="Left after, another amount" />
          </Field>
        ) : (
          <Choice on={false} onClick={() => setChosen(null)}>Other</Choice>
        )}
      </Panel>

      <SectionLabel>Take it from</SectionLabel>
      {sources.map((source) => {
        const place = plan.takes.findIndex((take) => take.id === source.id)
        const isPicked = place >= 0
        const after = availableAfter(source, plan)
        return (
          <Row
            key={source.id}
            lead={<Order place={isPicked ? place + 1 : null} />}
            title={source.name}
            aside={isPicked && source.available !== null ? `${formatExact(source.available)} →` : undefined}
            amount={after === null ? undefined : formatExact(after)}
            checked={isPicked}
            onClick={() => setPicked(pickSource(plan, source.id))}
          />
        )
      })}
      {sources.length === 0 && (
        <p className="py-2 text-xs text-muted-foreground">Nothing is left in any other category</p>
      )}
      <Notice>{error}</Notice>
    </Sheet>
  )
}

/** The place of a picked source: the first gives all it can before the next. */
function Order({ place }: { place: number | null }) {
  return (
    <span aria-hidden className="w-6 shrink-0">
      <span
        className={cn(
          "grid size-5 place-items-center rounded-full border border-muted-foreground text-xs font-medium",
          place && "border-foreground bg-foreground text-background"
        )}
      >
        {place}
      </span>
    </span>
  )
}
