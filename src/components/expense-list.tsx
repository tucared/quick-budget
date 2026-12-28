"use client"

import { Fragment, memo, useCallback, useMemo, useState } from "react"
import { format } from "date-fns"
import { EditExpenseSheet } from "@/components/edit-expense-sheet"
import { Notice } from "@/components/ui/notice"
import { Emoji, Row, SectionLabel } from "@/components/ui/row"
import { fetchSplit } from "@/lib/client/data"
import { useToday } from "@/lib/contexts/today-context"
import { useCurrencies } from "@/lib/contexts/user-context"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { formatExact, formatInCurrency, sum, toCents } from "@/lib/money"
import { groupSplitSiblings, partitionSplitSiblings } from "@/lib/split-utils"
import { createClient } from "@/lib/supabase"
import { isSplitGroup, type Category, type Expense, type ExpenseWithDetails } from "@/lib/types"

interface ExpenseListProps {
  expenses: ExpenseWithDetails[]
  categories: Category[]
  /** They are all of one category, and one month: then it isn't repeated, and a split shows only its half. */
  oneCategory?: boolean
  onSaved: (saved: Expense[]) => void
  onDeleted: (ids: string[]) => void
}

/** Expenses, newest first. Tapping one opens it to edit or delete, unless it is synced. */
export function ExpenseList({ expenses, categories, oneCategory = false, onSaved, onDeleted }: ExpenseListProps) {
  const today = useToday()
  const [editing, setEditing] = useState<Expense[] | null>(null)
  const [error, setError] = useState("")

  const lines = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]))
    const isAllowance = new Map(categories.map((c) => [c.id, c.exclude_from_budget_total]))
    const newestFirst = expenses.toSorted(
      (a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at)
    )
    const items = oneCategory ? newestFirst : groupSplitSiblings(newestFirst)
    return items.map((item) => {
      if (!isSplitGroup(item)) return { rows: [item], category: byId.get(item.category_id) }
      const { primary, overflow } = partitionSplitSiblings(item, isAllowance)
      return {
        rows: [primary, overflow],
        category: byId.get(primary.category_id),
        paidBy: byId.get(overflow.category_id),
      }
    })
  }, [expenses, categories, oneCategory])

  const edit = useCallback(async (rows: Expense[]) => {
    setError("")
    const [row] = rows
    if (rows.length === 2 || !row.split_group_id) return setEditing(rows)
    // The other half isn't in the list: it is in another category, or on another
    // page. Never edit half a split.
    const { data, error: failed } = await fetchSplit(createClient(), row.split_group_id)
    if (!data) return setError(getErrorMessage(failed))
    setEditing(data.length >= 2 ? data.slice(0, 2) : rows)
  }, [])

  return (
    <>
      <Notice>{error}</Notice>
      {lines.map(({ rows, category, paidBy }, i) => {
        const date = rows[0].expense_date
        const previous = i === 0 ? today : lines[i - 1].rows[0].expense_date
        return (
          <Fragment key={rows[0].id}>
            {!oneCategory && monthPrefix(date) !== monthPrefix(previous) && (
              <div className="pt-4">
                <SectionLabel>{format(parseLocalDate(date), "MMMM yyyy")}</SectionLabel>
              </div>
            )}
            <ExpenseRow
              rows={rows}
              day={i > 0 && date === previous ? "" : date === today ? "Today" : format(parseLocalDate(date), "EEE d")}
              category={category}
              paidBy={paidBy}
              showIcon={!oneCategory}
              onEdit={edit}
            />
          </Fragment>
        )
      })}
      {editing && (
        <EditExpenseSheet
          key={editing.map((row) => row.id + row.updated_at).join()}
          siblings={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
          onDeleted={onDeleted}
        />
      )}
    </>
  )
}

interface ExpenseRowProps {
  /** One, or the two halves of a split: they share everything but the category and amounts. */
  rows: ExpenseWithDetails[]
  /** Empty for the second expense of a day. */
  day: string
  category?: Category
  /** The allowance that paid what was above the cap. */
  paidBy?: Category
  showIcon: boolean
  onEdit: (rows: Expense[]) => void
}

const ExpenseRow = memo(function ExpenseRow({ rows, day, category, paidBy, showIcon, onEdit }: ExpenseRowProps) {
  const { baseCurrency } = useCurrencies()
  const [first] = rows
  const notes = [first.syncedFrom, first.is_cash && "cash", rows.length === 1 && first.split_group_id && "split"].filter(Boolean)

  return (
    <Row
      lead={
        <>
          <span className="w-11 shrink-0 whitespace-nowrap text-xs text-muted-foreground">{day}</span>
          {showIcon && <Emoji>{category?.icon ?? ""}</Emoji>}
        </>
      }
      title={first.description || category?.name || "Uncategorized"}
      note={
        (paidBy || notes.length > 0) && (
          <>
            {paidBy && (
              <>
                <span aria-hidden>{paidBy.icon} </span>
                <span className="sr-only">partly paid by {paidBy.name} </span>
              </>
            )}
            {notes.join(" · ")}
          </>
        )
      }
      aside={
        first.currency === baseCurrency
          ? undefined
          : formatInCurrency(sum(rows.map((row) => toCents(row.amount))), first.currency)
      }
      amount={formatExact(sum(rows.map((row) => toCents(row.converted_amount))))}
      onClick={first.syncedFrom ? undefined : () => onEdit(rows)}
    />
  )
})
