"use client"

import { memo } from "react"
import { Pencil, Trash2 } from "lucide-react"
import type { Category } from "@/lib/types"
import { EXPENSE_ROW_HEIGHT } from "@/components/expense-row-height"
import { formatCurrency } from "@/lib/currency"
import { useCurrency } from "@/lib/contexts/user-context"

interface ExpenseCardExpense {
  id: string
  category_id: string | null
  description: string | null
  is_cash: boolean
  amount: number
  currency: string
  converted_amount: number
  expense_date: string
  split_group_id: string | null
}

interface ExpenseCardProps {
  expense: ExpenseCardExpense
  category: Category | null | undefined
  /** The day's name, on the first row of a day. */
  day: string | null
  /** Of a split expense, the category of the half this row doesn't stand for: the
   *  allowance in the list, either one inside a category. */
  otherCategory?: Category | null
  isShowingDelete: boolean
  isDeleting: boolean
  /** When set, this row was mirrored from the named Tricount: name it and
   *  suppress edit/delete (managed in Settings → Tricount). */
  syncedFrom?: string | null
  onCardClick: (id: string) => void
  onEdit?: (id: string) => void
  onDelete: (id: string, e: React.MouseEvent) => void
}

/** One expense in a list: a row of one height, whatever it holds. */
function ExpenseCardImpl({
  expense,
  category,
  day,
  otherCategory = null,
  isShowingDelete,
  isDeleting,
  syncedFrom = null,
  onCardClick,
  onEdit,
  onDelete,
}: ExpenseCardProps) {
  const { baseCurrency, format: fmt } = useCurrency()
  // Synced (Tricount) rows are read-only here — managed in Settings → Tricount.
  const synced = !!syncedFrom
  return (
    <div
      className={`overflow-hidden transition-all duration-300 ${
        isDeleting ? "h-0 opacity-0 -translate-x-4" : `${EXPENSE_ROW_HEIGHT} opacity-100`
      }`}
    >
      {/* onClick is the mobile tap-to-reveal for edit/delete buttons; on md+ the buttons appear on CSS hover instead */}
      <div
        className={`group relative flex items-start gap-2 ${EXPENSE_ROW_HEIGHT} pt-1.5 px-1 leading-5 ${
          synced ? "cursor-default" : "cursor-pointer md:cursor-default"
        }`}
        onClick={synced ? undefined : () => onCardClick(expense.id)}
      >
        <div className="w-[46px] shrink-0 text-xs text-muted-foreground tabular-nums">{day}</div>
        <div className="w-[22px] shrink-0 text-center">
          {category && <span role="img" aria-label={category.name}>{category.icon}</span>}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            {/* When a description is set it replaces the category name as the
                title; otherwise the category name stands in. */}
            <span className="truncate text-sm font-medium">
              {expense.description || category?.name || "Uncategorized"}
            </span>
            {expense.is_cash && (
              <span className="shrink-0 text-[10px] leading-[14px] tracking-wide text-muted-foreground border border-border rounded px-1">
                Cash
              </span>
            )}
            {otherCategory && (
              <span className="shrink-0 text-sm" role="img" aria-label={`Split with ${otherCategory.name}`}>
                {otherCategory.icon}
              </span>
            )}
          </div>
          {synced && (
            <div
              className="truncate text-[11px] leading-[14px] text-muted-foreground"
              title={`Synced from “${syncedFrom}” — manage in Settings → Tricount`}
            >
              {syncedFrom}
            </div>
          )}
        </div>
        <div className="relative shrink-0 self-stretch text-right tabular-nums">
          <div className="text-sm font-semibold">{fmt(expense.converted_amount)}</div>
          {expense.currency !== baseCurrency && (
            <div className="text-[11px] leading-[14px] text-muted-foreground">
              {formatCurrency(expense.amount, 2, expense.currency)}
            </div>
          )}
          {/* Over the amount and at least as wide, so that showing them moves nothing
              and leaves no part of a number beside them. */}
          {!synced && (
            <div
              className={`absolute right-0 inset-y-0 min-w-full flex items-center justify-end gap-0.5 pl-2 bg-background transition-opacity ${
                isShowingDelete
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto"
              }`}
            >
              {onEdit && (
                <button
                  onClick={(e) => { e.stopPropagation(); onEdit(expense.id) }}
                  className="p-1.5 hover:bg-accent rounded-md text-muted-foreground hover:text-foreground"
                  aria-label="Edit expense"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={(e) => onDelete(expense.id, e)}
                className="p-1.5 hover:bg-destructive/10 rounded-md text-muted-foreground hover:text-destructive"
                aria-label="Delete expense"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export const ExpenseCard = memo(ExpenseCardImpl)
