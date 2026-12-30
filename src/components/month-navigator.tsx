"use client"

import { format, addMonths, subMonths } from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToday } from "@/lib/contexts/today-context"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"

interface MonthNavigatorProps {
  budgetMonth: string // yyyy-MM-dd format (first of month)
  onNavigate: (budgetMonth: string) => void
}

export function MonthNavigator({ budgetMonth, onNavigate }: MonthNavigatorProps) {
  const current = parseLocalDate(budgetMonth)
  const today = useToday()

  const navigate = (date: Date) => onNavigate(format(date, "yyyy-MM-dd"))

  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <Button
        variant="ghost"
        size="icon"
        onClick={() => navigate(subMonths(current, 1))}
        aria-label="Previous month"
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>
      <span className="text-lg font-semibold min-w-[150px] sm:min-w-[160px] text-center whitespace-nowrap">
        {format(current, "MMMM yyyy")}
      </span>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => navigate(addMonths(current, 1))}
        disabled={monthPrefix(budgetMonth) === monthPrefix(today)}
        aria-label="Next month"
      >
        <ChevronRight className="h-5 w-5" />
      </Button>
    </div>
  )
}
