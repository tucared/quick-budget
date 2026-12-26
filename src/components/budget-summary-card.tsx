import { Card, CardContent } from "@/components/ui/card"
import { CopyAmountButton } from "@/components/copy-amount-button"
import type { BudgetSummary } from "@/lib/types"
import { formatCurrency, formatNumber } from "@/lib/currency"
import { budgetPace, PACE_STYLES } from "@/lib/budget-pace"
import { useToday } from "@/lib/contexts/today-context"
import { round2 } from "@/lib/split-utils"

interface BudgetSummaryCardProps {
  budgets: BudgetSummary[]
  /** The monthly target, or without one the sum of the allocations. */
  planned: number
  hasTarget: boolean
  budgetMonth: string
  /** The household's base currency for all amounts on this card. */
  baseCurrency?: string
}

export function BudgetSummaryCard({ budgets, planned, hasTarget, budgetMonth, baseCurrency = "EUR" }: BudgetSummaryCardProps) {
  const totalSpent = round2(budgets.reduce((sum, b) => sum + Number(b.spent_amount), 0))
  const { remaining, percentage, status, label } = budgetPace({ planned, spent: totalSpent, budgetMonth, today: useToday() })
  const style = PACE_STYLES[status]

  return (
    <Card className={`border-l-4 ${style.border} ${style.bg}`}>
      <CardContent className="pt-4 pb-4">
        {/* Hero: remaining amount, with the pace status lifted to the top-right */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground mb-0.5 font-medium">Remaining this month</div>
            <div className={`text-3xl font-bold ${style.text}`}>
              {formatCurrency(remaining, 2, baseCurrency)}
            </div>
          </div>
          <span className={`shrink-0 text-xs font-medium ${style.text}`}>
            {label}
          </span>
        </div>

        {/* Progress bar */}
        <div className="h-1.5 bg-foreground/10 rounded-full overflow-hidden mb-2">
          <div
            className={`h-full transition-all duration-300 ${style.indicator}`}
            style={{ width: `${Math.min(percentage ?? 0, 100)}%` }}
          />
        </div>

        <div className="flex items-center text-xs text-muted-foreground">
          <span>
            {formatCurrency(totalSpent, 2, baseCurrency)} of {formatCurrency(planned, 2, baseCurrency)} spent
            {percentage !== null && ` · ${formatNumber(percentage, 0)}%${hasTarget ? " of target" : ""}`}
          </span>
          <CopyAmountButton amount={totalSpent} label="total spent, without allowances" />
        </div>
      </CardContent>
    </Card>
  )
}
