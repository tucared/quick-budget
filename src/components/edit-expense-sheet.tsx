"use client"

import { useRef, useState } from "react"
import { ExpensePanel } from "@/components/expense-panel"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Sheet } from "@/components/ui/sheet"
import { deleteExpense } from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { openExpense } from "@/lib/expense-plan"
import { useExpenseDraft } from "@/lib/hooks/use-expense-draft"
import { createClient } from "@/lib/supabase"
import type { Category, Expense } from "@/lib/types"

interface EditExpenseSheetProps {
  /** One row, or the two halves of a split: they are edited as one expense. */
  siblings: Expense[]
  categories: Category[]
  onClose: () => void
  onSaved: (saved: Expense[]) => void
  onDeleted: (ids: string[]) => void
}

export function EditExpenseSheet({ siblings, categories, onClose, onSaved, onDeleted }: EditExpenseSheetProps) {
  // The expense as it was on opening. Kept from the first render, so that the
  // halves never swap, and "unchanged" always means since then.
  const [opened] = useState(() => openExpense(siblings, categories))
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")
  const amountRef = useRef<HTMLInputElement>(null)
  const form = useExpenseDraft({
    categories,
    opened,
    onSaved: (saved, { goneIds, hasNotice }) => {
      onSaved(saved)
      if (goneIds.length > 0) onDeleted(goneIds)
      if (!hasNotice) onClose()
    },
  })
  const busy = deleting || form.status === "saving"

  async function remove() {
    setDeleting(true)
    setError("")
    const { data: ids, error: failed } = await deleteExpense(createClient(), opened.rows[0])
    if (ids) {
      // Also what was gone already, when the list hadn't heard of it.
      onDeleted([...opened.rows.map((row) => row.id), ...ids])
      onClose()
    } else {
      setError(getErrorMessage(failed))
      setDeleting(false)
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Edit expense"
      footer={
        form.status === "saved" ? (
          <Button variant="outline" onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="outline" onClick={remove} disabled={busy}>{deleting ? "Deleting…" : "Delete"}</Button>
            <Button onClick={form.save} disabled={busy || !form.canSave}>
              {form.status === "saving" ? "Saving…" : "Save"}
            </Button>
          </>
        )
      }
    >
      <ExpensePanel form={form} categories={categories} amountRef={amountRef} />
      <Notice>{error}</Notice>
    </Sheet>
  )
}
