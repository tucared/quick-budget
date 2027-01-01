"use client"

import { Fragment, type ReactNode } from "react"
import { useToday } from "@/lib/contexts/today-context"
import { dayMarks } from "@/lib/date-utils"

/**
 * A list of expenses, newest first, between hairlines. A day is named beside its
 * first row, not above it, so a day with one expense takes no more room.
 */
export function ExpenseDays({
  rows,
  monthLines = false,
}: {
  rows: { key: string; date: string; render: (day: string | null) => ReactNode }[]
  /** For a list that runs over several months. */
  monthLines?: boolean
}) {
  const marks = dayMarks(rows.map((row) => row.date), useToday())

  return (
    <div className="divide-y divide-border">
      {rows.map((row, i) => (
        <Fragment key={row.key}>
          {monthLines && marks[i].month && (
            <div className="px-1 pt-3.5 pb-1.5 text-xs font-medium">{marks[i].month}</div>
          )}
          {row.render(marks[i].day)}
        </Fragment>
      ))}
    </div>
  )
}
