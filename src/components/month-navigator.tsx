"use client"

import { useSyncExternalStore } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { format, addMonths, subMonths } from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { parseLocalDate } from "@/lib/date-utils"

interface MonthNavigatorProps {
  budgetMonth: string // yyyy-MM-dd format (first of month)
}

const subscribe = () => () => {}

export function MonthNavigator({ budgetMonth }: MonthNavigatorProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const current = parseLocalDate(budgetMonth)
  // Unknown until hydrated: the server's clock (UTC) can be in another month, and
  // React keeps a `disabled` the server got wrong.
  const thisMonth = useSyncExternalStore(
    subscribe,
    () => format(new Date(), "yyyy-MM"),
    () => null
  )

  function navigate(date: Date) {
    const params = new URLSearchParams(searchParams.toString())
    // Always explicit: without it the server picks the month by its own clock (UTC),
    // which around midnight can be the month before or after the browser's.
    params.set("month", format(date, "yyyy-MM"))
    router.push(`/budget?${params}`)
  }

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
        disabled={thisMonth === null || format(current, "yyyy-MM") === thisMonth}
        aria-label="Next month"
      >
        <ChevronRight className="h-5 w-5" />
      </Button>
    </div>
  )
}
