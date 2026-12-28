"use client"

import { useMemo } from "react"
import { Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts"
import { Card, CardContent } from "@/components/ui/card"
import { budgetPace, PACE_STYLES } from "@/lib/budget-pace"
import { burndown } from "@/lib/burndown"
import { useToday } from "@/lib/contexts/today-context"
import type { BudgetSummary, Expense } from "@/lib/types"

interface BudgetBurndownChartClientProps {
  budgets: BudgetSummary[]
  budgetMonth: string // "2026-01-01" format
  expenses: Expense[]
  /** The monthly target, or without one the sum of the allocations. */
  planned: number
}

/** Shows the trend, not amounts: those are on the summary card, whose color it shares. */
export function BudgetBurndownChartClient({ budgets, budgetMonth, expenses, planned }: BudgetBurndownChartClientProps) {
  const today = useToday()

  const { days, steps, weekends } = useMemo(() => {
    const shared = new Set(budgets.map((b) => b.category_id))
    return burndown(expenses.filter((e) => shared.has(e.category_id)), planned, budgetMonth, today)
  }, [budgets, expenses, planned, budgetMonth, today])

  if (budgets.length === 0) return null

  const spent = budgets.reduce((sum, b) => sum + Number(b.spent_amount), 0)
  const { status } = budgetPace({ planned, spent, budgetMonth, today })

  const weekendLabels = new Map(
    weekends.map(({ from, to }) => [(from + to) / 2, to - from === 1 ? `${to}` : `${from + 1} ${to}`])
  )

  return (
    <Card>
      <CardContent className="pt-4 pb-2">
        <h3 className="text-xs font-medium text-muted-foreground mb-3">Remaining by day</h3>
        <div
          role="img"
          aria-label="What remains by day, against an even spread over the month"
          className={`h-[132px] ${PACE_STYLES[status].text}`}
        >
          <ResponsiveContainer width="100%" height={132}>
            <LineChart data={steps} margin={{ top: 2, right: 1, left: 1, bottom: 0 }} accessibilityLayer={false}>
              {weekends.map(({ from, to }) => (
                <ReferenceArea key={from} x1={from} x2={to} fill="var(--muted)" fillOpacity={0.6} />
              ))}
              <XAxis
                dataKey="x"
                type="number"
                domain={[0, days]}
                ticks={[...weekendLabels.keys()]}
                tickFormatter={(x: number) => weekendLabels.get(x) ?? ""}
                interval={0}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                tickLine={false}
                axisLine={false}
                height={22}
              />
              <YAxis hide type="number" domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(planned, max)]} />
              <ReferenceLine y={0} stroke="var(--border)" />
              <ReferenceLine
                segment={[{ x: 0, y: planned }, { x: days, y: 0 }]}
                stroke="var(--muted-foreground)"
                strokeDasharray="5 5"
              />
              <Line
                type="stepAfter"
                dataKey="remaining"
                stroke="currentColor"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}
