import { Card, CardContent } from "@/components/ui/card"
import { PaceBar } from "@/components/pace-bar"
import { CopyAmountButton } from "@/components/copy-amount-button"
import type { BudgetSummary } from "@/lib/types"
import { formatCurrency, formatNumber } from "@/lib/currency"
import { budgetPace, PACE_STYLES } from "@/lib/budget-pace"
import { useToday } from "@/lib/contexts/today-context"
import { round2 } from "@/lib/split-utils"
import { monthPrefix } from "@/lib/date-utils"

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
  const today = useToday()
  const { remaining, percentage, status, pace } = budgetPace({ planned, spent: totalSpent, budgetMonth, today })
  const isCurrentMonth = monthPrefix(today) === monthPrefix(budgetMonth)
  const style = PACE_STYLES[status]
  // Whole, and never better than it is.
  const abovePace = pace && Math.ceil(pace.above)

  return (
    <Card className={`border-l-4 ${style.border} ${style.bg}`}>
      <CardContent className="pt-4 pb-4">
        {/* Hero: remaining amount, and opposite it how far that is from the pace */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground mb-0.5 font-medium">{isCurrentMonth ? "Remaining this month" : "Remaining"}</div>
            <div className={`text-3xl font-bold ${style.text}`}>
              {formatCurrency(remaining, 2, baseCurrency)}
            </div>
          </div>
          {abovePace !== null && (
            <div className="shrink-0 text-right">
              <div className="text-xs text-muted-foreground mb-0.5 font-medium">
                {abovePace > 0 ? "Above pace" : abovePace < 0 ? "Under pace" : "On pace"}
              </div>
              {abovePace !== 0 && (
                // As high as the amount opposite, to stand on the same line.
                <div className={`text-lg leading-9 font-semibold ${style.text}`}>
                  {formatCurrency(Math.abs(abovePace), 0, baseCurrency)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Progress bar */}
        <PaceBar spent={percentage ?? 0} pace={pace?.percentage ?? null} indicator={style.indicator} className="h-1.5 mb-2" />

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
