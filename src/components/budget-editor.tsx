"use client"

import { useState } from "react"
import { format } from "date-fns"
import { AmountInput } from "@/components/ui/amount-input"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Field, Panel } from "@/components/ui/panel"
import { Emoji, SectionLabel } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import { saveBudget } from "@/lib/client/data"
import { parseLocalDate } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { formatExact, minus, sum, toCents, ZERO, type Cents } from "@/lib/money"
import { createClient } from "@/lib/supabase"
import type { BudgetSummary, Category, MonthlyBudgetTarget } from "@/lib/types"

interface BudgetEditorProps {
  householdId: string
  budgetMonth: string
  categories: Category[]
  /** The month as it is on opening. A later reload doesn't touch what is being typed. */
  rows: BudgetSummary[]
  target: MonthlyBudgetTarget | null
  onClose: () => void
  onSaved: () => void
}

/** Plans a whole month: its target, and each category's allocation. */
export function BudgetEditor({ householdId, budgetMonth, categories, rows, target, onClose, onSaved }: BudgetEditorProps) {
  const [savedTarget] = useState(() => (target ? toCents(target.target_amount) : null))
  const [targetAmount, setTargetAmount] = useState<Cents>(savedTarget ?? ZERO)
  const [amounts, setAmounts] = useState<Record<string, Cents>>(() =>
    Object.fromEntries(rows.map((row) => [row.category_id, toCents(row.allocated_amount)]))
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const amountOf = (category: Category) => amounts[category.id] ?? ZERO
  const shared = categories.filter((c) => !c.exclude_from_budget_total)
  const allowances = categories.filter((c) => c.exclude_from_budget_total)
  const allocated = sum(shared.map(amountOf))
  // A saved target of 0 stays: its whole amount was moved to an allowance, and
  // moving it back only works while the target exists.
  const hasTarget = targetAmount > 0 || savedTarget === 0
  const pool = minus(targetAmount, allocated)

  async function save() {
    setSaving(true)
    setError("")
    const { error: failed } = await saveBudget(createClient(), {
      householdId,
      budgetMonth,
      allocations: categories.map((c) => ({ categoryId: c.id, amount: amountOf(c) })),
      target: targetAmount === (savedTarget ?? ZERO) ? null : targetAmount,
    })
    setSaving(false)
    if (failed) setError(getErrorMessage(failed))
    else onSaved()
  }

  const fields = (group: Category[]) => (
    <Panel className="mb-4">
      {group.map((category) => (
        <Field key={category.id} className="gap-2">
          <Emoji>{category.icon}</Emoji>
          <span className="max-w-[60%] shrink-0 truncate">{category.name}</span>
          <AmountInput
            label={category.name}
            value={amountOf(category)}
            onChange={(amount) => setAmounts((now) => ({ ...now, [category.id]: amount }))}
          />
        </Field>
      ))}
    </Panel>
  )

  return (
    <Sheet
      open
      // Stays open while saving: reopened before the answer, it would hold the old amounts.
      onOpenChange={(open) => !open && !saving && onClose()}
      title={`Budget for ${format(parseLocalDate(budgetMonth), "MMMM yyyy")}`}
      footer={
        <>
          <div className="flex flex-col justify-center text-xs text-muted-foreground">
            <span>Allocated {formatExact(allocated)}</span>
            {hasTarget && (
              <span className={pool < 0 ? "text-over" : undefined}>
                {pool < 0 ? `Over the target by ${formatExact(minus(ZERO, pool))}` : `Unallocated ${formatExact(pool)}`}
              </span>
            )}
          </div>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </>
      }
    >
      <Panel className="mt-2 mb-4">
        <Field className="gap-2">
          <span className="shrink-0">Monthly target</span>
          <AmountInput label="Monthly target" value={targetAmount} onChange={setTargetAmount} />
        </Field>
      </Panel>
      {shared.length > 0 && <SectionLabel>Shared categories</SectionLabel>}
      {shared.length > 0 && fields(shared)}
      {allowances.length > 0 && <SectionLabel>Allowances, outside the target</SectionLabel>}
      {allowances.length > 0 && fields(allowances)}
      <Notice>{error}</Notice>
    </Sheet>
  )
}
