"use client"

import type { ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { format, addMonths, subMonths } from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToday } from "@/lib/contexts/today-context"
import { monthPrefix, parseLocalDate } from "@/lib/date-utils"

interface MonthNavigatorProps {
  budgetMonth: string // yyyy-MM-dd format (first of month)
  children?: ReactNode
}

export function MonthNavigator({ budgetMonth, children }: MonthNavigatorProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const current = parseLocalDate(budgetMonth)
  const today = useToday()

  function navigate(date: Date) {
    const params = new URLSearchParams(searchParams.toString())
    // Always explicit: without it the server picks the month, and it doesn't always
    // know the device's time zone.
    params.set("month", format(date, "yyyy-MM"))
    router.push(`/budget?${params}`)
  }

  return (
    <div className="-ml-3.5 flex h-12 items-center">
      <Button variant="ghost" size="icon" onClick={() => navigate(subMonths(current, 1))} aria-label="Previous month">
        <ChevronLeft />
      </Button>
      <h1 className="font-medium">{format(current, "MMMM yyyy")}</h1>
      {monthPrefix(budgetMonth) < monthPrefix(today) && (
        <Button variant="ghost" size="icon" onClick={() => navigate(addMonths(current, 1))} aria-label="Next month">
          <ChevronRight />
        </Button>
      )}
      <div className="ml-auto">{children}</div>
    </div>
  )
}
