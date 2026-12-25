import { Card, CardContent } from "@/components/ui/card"
import { CopyAmountButton } from "@/components/copy-amount-button"
import type { BudgetSummary } from "@/lib/types"
import { formatCurrency, formatNumber } from "@/lib/currency"
import { getBudgetProgressBarColor, getBudgetStatusLabel, getBudgetStatusColor, getBudgetStatusTheme } from "@/lib/budget-utils"

interface BudgetSummaryCardProps {
  budgets: BudgetSummary[]
  target?: { amount: number; unallocated: number }
  dayOfMonth?: number
  daysInMonth?: number
  /** The household's base currency for all amounts on this card. */
  baseCurrency?: string
}

export function BudgetSummaryCard({ budgets, target, dayOfMonth, daysInMonth, baseCurrency = "EUR" }: BudgetSummaryCardProps) {
  const totalAllocated = budgets.reduce((sum, b) => sum + Number(b.allocated_amount), 0)
  const totalSpent = budgets.reduce((sum, b) => sum + Number(b.spent_amount), 0)
  const paceBaseline = target ? target.amount : totalAllocated
  const totalRemaining = paceBaseline - totalSpent
  const percentSpent = paceBaseline > 0 ? (totalSpent / paceBaseline) * 100 : 0
  const theme = getBudgetStatusTheme(percentSpent, dayOfMonth, daysInMonth, totalRemaining)
  const statusColor = getBudgetStatusColor(percentSpent, dayOfMonth, daysInMonth, totalRemaining)

  return (
    <Card className={`border-l-4 ${theme.border} ${theme.bg}`}>
      <CardContent className="pt-4 pb-4">
        {/* Hero: remaining amount, with the pace status lifted to the top-right */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground mb-0.5 font-medium">Remaining this month</div>
            <div className={`text-3xl font-bold ${statusColor}`}>
              {formatCurrency(totalRemaining, 2, baseCurrency)}
            </div>
          </div>
          <span className={`shrink-0 text-xs font-medium ${statusColor}`}>
            {getBudgetStatusLabel(percentSpent, dayOfMonth, daysInMonth, totalRemaining)}
          </span>
        </div>

        {/* Progress bar */}
        <div className="h-1.5 bg-foreground/10 rounded-full overflow-hidden mb-2">
          <div
            className={`h-full transition-all duration-300 ${getBudgetProgressBarColor(percentSpent, dayOfMonth, daysInMonth, totalRemaining)}`}
            style={{ width: `${Math.min(percentSpent, 100)}%` }}
          />
        </div>

        <div className="flex items-center text-xs text-muted-foreground">
          <span>
            {formatCurrency(totalSpent, 2, baseCurrency)} of {formatCurrency(paceBaseline, 2, baseCurrency)} spent · {formatNumber(percentSpent, 0)}%{target ? " of target" : ""}
          </span>
          <CopyAmountButton amount={totalSpent} label="total spent, without allowances" />
        </div>
      </CardContent>
    </Card>
  )
}
