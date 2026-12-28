"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { ChevronLeft } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ViewHeaderProps {
  title: ReactNode
  onBack: () => void
  /** An action on the right, where the month has Edit. */
  children?: ReactNode
}

/** The top line of a view inside the budget page: it looks like the month's own. */
export function ViewHeader({ title, onBack, children }: ViewHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  // What had the focus is gone, and a screen reader should hear where it is now.
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  return (
    <div className="flex items-center justify-between gap-2 mb-6">
      <div className="flex items-center gap-1 sm:gap-2 min-w-0">
        <Button variant="ghost" size="icon" className="shrink-0" onClick={onBack} aria-label="Back">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold truncate outline-hidden">{title}</h2>
      </div>
      {children}
    </div>
  )
}
