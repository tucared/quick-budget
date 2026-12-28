"use client"

import { useMemo, useState } from "react"
import { AddMoney } from "@/components/add-money"
import { ExpenseList } from "@/components/expense-list"
import { BigNumber } from "@/components/ui/big-number"
import { Button } from "@/components/ui/button"
import { PaceBar } from "@/components/ui/pace-bar"
import { SectionLabel } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import type { BudgetMonth, CategoryBudget } from "@/lib/budget-month"
import { formatExact } from "@/lib/money"
import type { Category, ExpenseWithDetails } from "@/lib/types"

interface CategorySheetProps {
  category: CategoryBudget
  month: BudgetMonth
  /** The month's, of every category. */
  expenses: ExpenseWithDetails[]
  categories: Category[]
  /** Money moves in the current month only. */
  canAddMoney: boolean
  onClose: () => void
  /** Something was saved: load the month again. */
  onChanged: () => void
}

/** One category in one month: what is left, its expenses, and adding money to it. */
export function CategorySheet(props: CategorySheetProps) {
  const { category, month, expenses, categories, canAddMoney, onClose, onChanged } = props
  const [adding, setAdding] = useState(false)
  const own = useMemo(
    () => expenses.filter((expense) => expense.category_id === category.id),
    [expenses, category.id]
  )

  if (adding) {
    return (
      <AddMoney
        category={category}
        month={month}
        onBack={() => setAdding(false)}
        onClose={onClose}
        onAdded={() => {
          onClose()
          onChanged()
        }}
      />
    )
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={category.name}
      icon={category.icon}
      footer={canAddMoney && <Button variant="outline" onClick={() => setAdding(true)}>Add money</Button>}
    >
      <BigNumber
        main={{ label: "Left", text: formatExact(category.left), amount: category.left }}
        tone={category.tone}
        aside={[
          { label: "Spent", text: formatExact(category.spent), amount: category.spent },
          { label: "Allocated", text: formatExact(category.allocated), amount: category.allocated },
        ]}
      />
      <PaceBar bar={category.bar} tone={category.tone} className="mb-6" />
      <SectionLabel>Expenses</SectionLabel>
      {own.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">None this month</p>
      ) : (
        <ExpenseList expenses={own} categories={categories} oneCategory onSaved={onChanged} onDeleted={onChanged} />
      )}
    </Sheet>
  )
}
