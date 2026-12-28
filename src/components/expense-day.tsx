"use client"

import type { ReactNode } from "react"
import { format, subDays } from "date-fns"
import { useToday } from "@/lib/contexts/today-context"
import { parseLocalDate } from "@/lib/date-utils"

/** One day in a list of expenses: its date, and the expenses between hairlines. */
export function ExpenseDay({ date, children }: { date: string; children: ReactNode }) {
  const today = useToday()
  const yesterday = format(subDays(parseLocalDate(today), 1), "yyyy-MM-dd")
  const label =
    date === today ? "Today" : date === yesterday ? "Yesterday" : format(parseLocalDate(date), "EEE, MMM d")

  return (
    <div className="mb-4">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70 mb-1.5 px-1">{label}</div>
      <div className="divide-y divide-border">{children}</div>
    </div>
  )
}
