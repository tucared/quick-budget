"use client"

import { useState } from "react"
import { format, subDays } from "date-fns"
import { Calendar } from "@/components/ui/calendar"
import { Choice } from "@/components/ui/panel"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useToday } from "@/lib/contexts/today-context"
import { parseLocalDate } from "@/lib/date-utils"
import { cn } from "@/lib/utils"

interface DatePickerProps {
  /** "yyyy-MM-dd" */
  date: string
  onDateChange: (date: string) => void
  className?: string
}

const toDateString = (date: Date) => format(date, "yyyy-MM-dd")

/** The date of an expense, as a cell of a panel. */
export function DatePicker({ date, onDateChange, className }: DatePickerProps) {
  const [open, setOpen] = useState(false)
  const today = useToday()
  const yesterday = toDateString(subDays(parseLocalDate(today), 1))

  function pick(picked: string) {
    onDateChange(picked)
    setOpen(false)
  }

  const isThisYear = date.slice(0, 4) === today.slice(0, 4)
  const text =
    date === today
      ? "Today"
      : date === yesterday
        ? "Yesterday"
        : format(parseLocalDate(date), isThisYear ? "EEE d MMM" : "d MMM yyyy")

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Date: ${text}`}
        className={cn("min-h-11 bg-background hover:bg-muted", className)}
      >
        {text}
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-auto overflow-hidden p-0">
        <div className="grid grid-cols-2 gap-px border-b bg-border">
          <Choice on={date === today} onClick={() => pick(today)}>Today</Choice>
          <Choice on={date === yesterday} onClick={() => pick(yesterday)}>Yesterday</Choice>
        </div>
        <Calendar
          mode="single"
          selected={parseLocalDate(date)}
          defaultMonth={parseLocalDate(date)}
          onSelect={(picked) => (picked ? pick(toDateString(picked)) : setOpen(false))}
          weekStartsOn={1}
        />
      </PopoverContent>
    </Popover>
  )
}
