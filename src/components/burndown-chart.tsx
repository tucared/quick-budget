"use client"

import { useMemo } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { budgetPace, PACE_STYLES } from "@/lib/budget-pace"
import { burndown, smoothPath } from "@/lib/burndown"
import { useToday } from "@/lib/contexts/today-context"
import type { BudgetSummary, Expense } from "@/lib/types"

interface BurndownChartProps {
  /** The categories it is about: the shared ones, or a single one. */
  budgets: BudgetSummary[]
  budgetMonth: string // "2026-01-01" format
  expenses: Expense[]
  /** One category's allocation. For the shared ones the target, or without one the sum of the allocations. */
  planned: number
}

/** Shows how the money went against the plan, not amounts: those are on the card above it, whose color it shares. */
export function BurndownChart({ budgets, budgetMonth, expenses, planned }: BurndownChartProps) {
  const today = useToday()

  const { days, points, weekends } = useMemo(() => {
    const ids = new Set(budgets.map((b) => b.category_id))
    return burndown(expenses.filter((e) => ids.has(e.category_id)), planned, budgetMonth, today)
  }, [budgets, expenses, planned, budgetMonth, today])

  if (budgets.length === 0 || planned <= 0) return null

  const spent = budgets.reduce((sum, b) => sum + Number(b.spent_amount), 0)
  const { status } = budgetPace({ planned, spent, budgetMonth, today })

  // The drawing is stretched over the card, with a day as the unit across. So nothing
  // needs to be measured first, and what must not stretch along is outside it.
  const amounts = points.map((p) => p.remaining)
  const top = Math.max(planned, ...amounts)
  const height = top - Math.min(0, ...amounts)
  const down = (amount: number) => ((top - amount) / height) * 100

  return (
    <Card>
      <CardContent className="pt-4 pb-2">
        <h3 className="text-xs font-medium text-muted-foreground mb-3">Remaining by day</h3>
        <div
          role="img"
          aria-label="What remains by day, against an even spread over the month"
          className={PACE_STYLES[status].text}
        >
          <svg
            viewBox={`0 0 ${days} 100`}
            preserveAspectRatio="none"
            className="block w-full h-[110px] overflow-visible *:[vector-effect:non-scaling-stroke]"
          >
            {weekends.map(({ from, to }) => (
              <rect key={from} x={from} width={to - from} height={100} fill="var(--muted)" fillOpacity={0.6} />
            ))}
            <path d={`M0,${down(0)}H${days}`} stroke="var(--border)" />
            <path d={`M0,${down(planned)}L${days},${down(0)}`} stroke="var(--muted-foreground)" strokeDasharray="5 5" />
            <path d={smoothPath(amounts.map(down))} fill="none" stroke="currentColor" strokeWidth={2} />
          </svg>
          <div className="relative h-[22px] text-[11px] leading-[22px] text-muted-foreground">
            {weekends.map(({ from, to }) => (
              <span
                key={from}
                className="absolute -translate-x-1/2 whitespace-nowrap"
                style={{ left: `${((from + to) / 2 / days) * 100}%` }}
              >
                {to - from === 1 ? to : `${from + 1} ${to}`}
              </span>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
