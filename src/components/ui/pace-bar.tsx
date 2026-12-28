import type { PaceBar as Bar, Tone } from "@/lib/pace"
import { cn } from "@/lib/utils"

const EXCESS = { neutral: "", ahead: "bg-ahead", over: "bg-over" }
const percent = (fraction: number) => `${fraction * 100}%`

/** A plan as a line: how much of it is spent, and a mark for today. The amounts beside it say the same in words. */
export function PaceBar({ bar, tone, className }: { bar: Bar; tone: Tone; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block h-px bg-border", className)}>
      <span
        className="absolute -top-px left-0 h-[3px] bg-muted-foreground transition-[width] duration-300"
        style={{ width: percent(bar.filled) }}
      />
      {tone !== "neutral" && (
        <span
          className={cn("absolute -top-px h-[3px]", EXCESS[tone])}
          style={{ left: percent(bar.filled), width: percent(bar.excessTo - bar.filled) }}
        />
      )}
      {bar.today !== null && (
        <span
          className="absolute -top-1 h-2 w-0.5 -translate-x-1/2 bg-foreground transition-[left] duration-300"
          style={{ left: percent(bar.today) }}
        />
      )}
    </span>
  )
}
