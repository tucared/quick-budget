"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase"
import type { Category, Expense } from "@/lib/types"
import { getErrorMessage } from "@/lib/error-handler"
import { ExpenseForm } from "@/components/expense-form"
import { ViewHeader } from "@/components/view-header"
import { fetchWholeExpense } from "@/lib/client/data"
import { wholeExpense } from "@/lib/split-utils"

interface EditExpenseViewProps {
  /** One half is enough: a split is edited as a unit. */
  expenseId: string
  /** The expenses the page has. What isn't among them is fetched. */
  known: Expense[]
  categories: Category[]
  onBack: () => void
  onSaved: (updated: Expense[]) => void
  onDeleted: (ids: string[]) => void
}

export function EditExpenseView({ expenseId, known, categories, onBack, onSaved, onDeleted }: EditExpenseViewProps) {
  // Kept as they were on opening: a change from elsewhere must not reset what is being typed.
  const [siblings, setSiblings] = useState(() => wholeExpense(expenseId, known))
  const [error, setError] = useState("")

  const isKnown = siblings !== null
  useEffect(() => {
    if (isKnown) return
    let cancelled = false
    fetchWholeExpense(createClient(), expenseId).then(({ data, error: failed }) => {
      if (cancelled) return
      if (data?.length) setSiblings(data)
      else setError(failed ? getErrorMessage(failed) : "This expense no longer exists")
    })
    return () => { cancelled = true }
  }, [isKnown, expenseId])

  return (
    <>
      <ViewHeader title={siblings?.length === 2 ? "Edit split expense" : "Edit expense"} onBack={onBack} />
      {error && <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>}
      {siblings && (
        <ExpenseForm
          categories={categories}
          onSaved={onSaved}
          editing={{ rows: siblings, onDeleted, onDone: onBack }}
        />
      )}
    </>
  )
}
