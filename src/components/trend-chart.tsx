import type { BudgetMonth } from "@/lib/budget-month"

/**
 * What is left of the month's plan, day by day, against spending it evenly.
 *
 * A day is the space between two ticks. The line steps down in the middle of the
 * day something was spent, so a weekend's spending falls inside its grey band, and
 * it stops at the end of today, where the rows below have their mark too.
 */
export function TrendChart({ month }: { month: BudgetMonth }) {
  const { days, weekends, steps, until } = month.trend
  const lowest = Math.min(0, ...steps.map((step) => step.left))
  const highest = Math.max(month.planned, ...steps.map((step) => step.left), 1)
  const y = (amount: number) => ((highest - amount) / (highest - lowest)) * 100
  const x = (day: number) => `${(day / days) * 100}%`

  const path = steps.map(({ day, left }) => `H${day - 0.5}V${y(left)}`).join("")

  return (
    <div role="img" aria-label="What was left through the month, against spending evenly">
      <svg viewBox={`0 0 ${days} 100`} preserveAspectRatio="none" className="block h-18 w-full overflow-visible">
        {weekends.map(({ from, to }) => (
          <rect key={from} x={from - 1} width={to - from + 1} height="100" className="fill-muted" />
        ))}
        <g fill="none" vectorEffect="non-scaling-stroke">
          <path
            d={`M0 ${y(month.planned)}L${days} ${y(0)}`}
            className="stroke-muted-foreground"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {until > 0 && (
            <path
              d={`M0 ${y(month.planned)}${path}H${until}`}
              className={month.left < 0 ? "stroke-over" : "stroke-foreground"}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      </svg>
      <div className="relative mb-2 h-6 border-t text-xs text-muted-foreground">
        {Array.from({ length: days + 1 }, (_, day) => (
          <span key={day} className="absolute top-0 h-1 w-px bg-border" style={{ left: x(day) }} />
        ))}
        {month.bar.today !== null && (
          <span className="absolute -top-1 h-2 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: x(until) }} />
        )}
        {weekends.map(({ from, to }) => (
          <span
            key={from}
            className="absolute top-1.5 -translate-x-1/2 whitespace-nowrap"
            style={{ left: x((from - 1 + to) / 2) }}
          >
            {from === to ? from : `${from} ${to}`}
          </span>
        ))}
      </div>
    </div>
  )
}
