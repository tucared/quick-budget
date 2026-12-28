interface PaceBarProps {
  /** Spent, as a percentage of the plan. */
  spent: number
  /** What the expense being entered adds, as a percentage of the plan. */
  adding?: number
  /** Where an even spread would be today. Null when there is no pace. */
  pace: number | null
  /** The color, from PACE_STYLES. */
  indicator: string
  /** Its height. */
  className?: string
}

/**
 * Spending against the plan, with a marker for today's pace: past the marker the bar
 * is orange. When more is spent than planned the bar holds all of it, so the marker
 * moves left, and shows by how much.
 */
export function PaceBar({ spent, adding = 0, pace, indicator, className = "h-1.5" }: PaceBarProps) {
  const scale = 100 / Math.max(100, spent + adding)
  const width = (percentage: number) => ({ width: `${Math.max(percentage, 0) * scale}%` })
  return (
    <div className={`relative ${className}`} aria-hidden="true">
      <div className="h-full bg-foreground/10 rounded-full overflow-hidden flex">
        <div className={`h-full transition-all duration-300 ${indicator}`} style={width(spent)} />
        {adding > 0 && <div className={`h-full transition-all duration-300 opacity-50 ${indicator}`} style={width(adding)} />}
      </div>
      {pace !== null && (
        <div
          className="absolute -inset-y-1 w-0.5 -ml-px rounded-full bg-foreground transition-all duration-300"
          style={{ left: `${pace * scale}%` }}
        />
      )}
    </div>
  )
}
