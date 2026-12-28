"use client"

import { useRef, useState } from "react"
import { ExpensePanel } from "@/components/expense-panel"
import { Button } from "@/components/ui/button"
import { useExpenseDraft } from "@/lib/hooks/use-expense-draft"
import type { Category, Expense } from "@/lib/types"

interface ExpenseFormProps {
  onExpenseSaved: (rows: Expense[]) => void
  initialCategories: Category[]
  /** Changes when an expense changed elsewhere: the amounts left are loaded again. */
  refreshSignal: number
}

/** Logs new expenses, one after another. */
export function ExpenseForm({ onExpenseSaved, initialCategories, refreshSignal }: ExpenseFormProps) {
  // Kept from the first render: a refresh must not move the buttons, or remove the
  // picked one, while the form is being filled in.
  const [categories] = useState(initialCategories)
  const amountRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLInputElement>(null)
  const form = useExpenseDraft({
    categories,
    refreshSignal,
    onSaved: (saved) => {
      onExpenseSaved(saved)
      amountRef.current?.focus()
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (form.canSave) void form.save()
      }}
    >
      <ExpensePanel
        form={form}
        categories={categories}
        autoFocus
        amountRef={amountRef}
        onAmountEnter={() => descriptionRef.current?.focus()}
        descriptionRef={descriptionRef}
      />
      <Button type="submit" className="mt-4 w-full" disabled={!form.canSave}>
        <span aria-live="polite">
          {form.status === "saving" ? "Saving…" : form.status === "saved" ? "Saved" : "Save"}
        </span>
      </Button>
    </form>
  )
}
