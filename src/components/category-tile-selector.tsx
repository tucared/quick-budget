"use client"

import { useLayoutEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { ownAllowance } from "@/lib/category-order"
import { useUser } from "@/lib/contexts/user-context"
import type { Category } from "@/lib/types"

interface CategoryTileSelectorProps {
  /** In the order to show them. */
  categories: Category[]
  value?: string
  onValueChange: (value: string) => void
}

/**
 * One row of tiles that scrolls sideways, and the member's own allowance at the end
 * of the line, which never moves.
 */
export function CategoryTileSelector({ categories, value, onValueChange }: CategoryTileSelectorProps) {
  const { user } = useUser()
  const own = ownAllowance(categories, user?.id)

  // Brings the picked tile into view: the form restores the last one, which may be far
  // along the row. Not with scrollIntoView, which can scroll the page too.
  const row = useRef<HTMLDivElement>(null)
  const picked = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!row.current || !picked.current) return
    const view = row.current.getBoundingClientRect()
    const tile = picked.current.getBoundingClientRect()
    if (tile.left < view.left) row.current.scrollBy({ left: tile.left - view.left })
    else if (tile.right > view.right) row.current.scrollBy({ left: tile.right - view.right })
  }, [value])

  const tile = (category: Category, className?: string) => (
    <button
      key={category.id}
      ref={category.id === value && category !== own ? picked : undefined}
      type="button"
      onClick={() => onValueChange(category.id)}
      aria-label={category.name}
      aria-pressed={category.id === value}
      title={category.name}
      className={cn(
        "flex items-center justify-center rounded-lg border py-2.5 text-center transition-colors",
        category.id === value
          ? "border-primary bg-primary/10 text-primary ring-1 ring-inset ring-primary"
          : "border-input bg-background hover:bg-accent hover:text-accent-foreground",
        className
      )}
    >
      <span className="text-lg leading-none">{category.icon}</span>
    </button>
  )

  return (
    <div className="grid grid-cols-6 gap-1.5">
      {/* Shows whole tiles only, and stops between them after a swipe. Fewer fill the row. */}
      <div
        ref={row}
        className={cn(
          "flex min-w-0 gap-1.5 overflow-x-auto overscroll-x-contain snap-x snap-mandatory motion-safe:scroll-smooth [scrollbar-width:none]",
          own ? "col-span-5" : "col-span-6"
        )}
      >
        {categories
          .filter((c) => c !== own)
          .map((c) =>
            tile(
              c,
              cn(
                "snap-start grow shrink-0",
                own ? "basis-[calc((100%-4*0.375rem)/5)]" : "basis-[calc((100%-5*0.375rem)/6)]"
              )
            )
          )}
      </div>
      {own && tile(own)}
    </div>
  )
}
