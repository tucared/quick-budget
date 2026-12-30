"use client"

import type { ReactNode } from "react"
import { useCurrency } from "@/lib/contexts/user-context"
import type { Category } from "@/lib/types"
import { ViewFooter } from "@/components/view-footer"
import { CentsInput } from "@/components/ui/cents-input"

interface BudgetAmountsProps {
  shared: Category[]
  allowances: Category[]
  /** By category id, in cents. */
  cents: Record<string, number>
  targetCents: number
  onCentsChange: (categoryId: string, cents: number) => void
  onTargetChange: (cents: number) => void
  /** The main button. */
  children: ReactNode
}

/** A monthly target and an amount per category: a month's budget, or the budget template. */
export function BudgetAmounts({
  shared,
  allowances,
  cents,
  targetCents,
  onCentsChange,
  onTargetChange,
  children,
}: BudgetAmountsProps) {
  const { format: formatAmount } = useCurrency()
  const fmt = (value: number) => formatAmount(value / 100)
  const allocated = shared.reduce((sum, c) => sum + cents[c.id], 0)
  const unallocated = targetCents - allocated

  const categoryRow = (c: Category) => (
    <AmountRow
      key={c.id}
      icon={c.icon}
      name={c.name}
      value={cents[c.id]}
      onChange={(value) => onCentsChange(c.id, value)}
    />
  )

  return (
    <>
      {shared.length > 0 && (
        <>
          <AmountRow name="Monthly target" value={targetCents} onChange={onTargetChange} />
          <div>
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Categories</h3>
            <div className="space-y-2">{shared.map(categoryRow)}</div>
          </div>
        </>
      )}

      {allowances.length > 0 && (
        <div>
          <h3 className="text-xs font-medium text-muted-foreground mb-2">Allowances</h3>
          <div className="space-y-2">{allowances.map(categoryRow)}</div>
        </div>
      )}

      <ViewFooter>
        {shared.length > 0 && (
          <div className="flex justify-between text-sm mb-2 px-1">
            <span className="text-muted-foreground">
              {targetCents === 0 ? "Allocated" : unallocated < 0 ? "Over the target by" : "Unallocated"}
            </span>
            <span className={`font-semibold ${targetCents > 0 && unallocated < 0 ? "text-destructive" : ""}`}>
              {fmt(targetCents === 0 ? allocated : Math.abs(unallocated))}
            </span>
          </div>
        )}
        {children}
      </ViewFooter>
    </>
  )
}

interface AmountRowProps {
  icon?: string
  name: string
  value: number
  onChange: (cents: number) => void
}

function AmountRow({ icon, name, value, onChange }: AmountRowProps) {
  return (
    <div className="h-12 flex items-center gap-2 pl-2.5 pr-1.5 rounded-md border bg-card">
      {icon && <span className="w-5 shrink-0 text-center text-base">{icon}</span>}
      <span className="text-sm font-medium truncate flex-1 min-w-0">{name}</span>
      <CentsInput value={value} onChange={onChange} label={name} className="w-28 shrink-0" />
    </div>
  )
}
