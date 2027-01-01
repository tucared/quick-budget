"use client"

import * as React from "react"
import { format, subDays } from "date-fns"
import { Calendar as CalendarIcon } from "lucide-react"

import { useToday } from "@/lib/contexts/today-context"
import { parseLocalDate } from "@/lib/date-utils"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

interface DatePickerProps {
  /** "yyyy-MM-dd", as is what onValueChange gets. */
  value: string
  onValueChange: (day: string) => void
  "aria-label": string
}

// As the category tiles of the same form.
const look = (isSelected: boolean) =>
  cn("flex-1 px-2 font-normal", isSelected && "border-primary bg-primary/10 text-primary ring-1 ring-primary")

/** Today, yesterday, or another day from a calendar: always one of the three is on. */
export function DatePicker({ value, onValueChange, "aria-label": label }: DatePickerProps) {
  const [open, setOpen] = React.useState(false)
  const today = useToday()
  const yesterday = format(subDays(parseLocalDate(today), 1), "yyyy-MM-dd")
  const isOther = value !== today && value !== yesterday
  const date = parseLocalDate(value)

  return (
    <div role="group" aria-label={label} className="flex gap-1.5">
      {[{ name: "Today", day: today }, { name: "Yesterday", day: yesterday }].map(({ name, day }) => (
        <Button
          key={name}
          type="button"
          variant="outline"
          className={look(value === day)}
          aria-pressed={value === day}
          onClick={() => onValueChange(day)}
        >
          {name}
        </Button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={cn(look(isOther), !isOther && "border-dashed text-muted-foreground")}
            aria-pressed={isOther}
            aria-label={isOther ? `Another day: ${format(date, "PPP")}` : "Another day"}
          >
            <CalendarIcon />
            {isOther && format(date, "MMM d")}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0">
          <Calendar
            mode="single"
            required
            selected={date}
            defaultMonth={date}
            onSelect={(picked) => {
              onValueChange(format(picked, "yyyy-MM-dd"))
              setOpen(false)
            }}
            weekStartsOn={1}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
