"use client"

import * as React from "react"
import { Check, MoreHorizontal } from "lucide-react"
import { cn } from "@/lib/utils"
import { tileCategories } from "@/lib/category-order"
import { useUser } from "@/lib/contexts/user-context"
import type { Category } from "@/lib/types"
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"

interface CategoryTileSelectorProps {
  /** In the order to show them. */
  categories: Category[]
  value?: string
  onValueChange: (value: string) => void
}

export function CategoryTileSelector({ categories, value, onValueChange }: CategoryTileSelectorProps) {
  const { user } = useUser()
  const [otherOpen, setOtherOpen] = React.useState(false)

  const tiles = tileCategories(categories, user?.id)
  const groups = [
    { heading: "Spending", options: categories.filter((c) => !c.exclude_from_budget_total) },
    { heading: "Allowances", options: categories.filter((c) => c.exclude_from_budget_total) },
  ].filter((group) => group.options.length > 0)

  const isSelectedInTiles = tiles.some((c) => c.id === value)
  const selectedCategory = value ? categories.find((c) => c.id === value) : null

  return (
    <>
      {/* One row: TILE_COUNT (category-order.ts) columns, and one for "…" */}
      <div className="grid grid-cols-5 gap-1.5">
        {tiles.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => onValueChange(category.id)}
            title={category.name}
            className={cn(
              "flex items-center justify-center rounded-lg border py-2.5 text-center transition-colors",
              value === category.id
                ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                : "border-input bg-background hover:bg-accent hover:text-accent-foreground"
            )}
          >
            <span className="text-lg leading-none">{category.icon || "·"}</span>
          </button>
        ))}

        {/* "Other" tile - shows selected non-tile category or generic "..." */}
        <button
          type="button"
          onClick={() => setOtherOpen(true)}
          title={!isSelectedInTiles && selectedCategory ? selectedCategory.name : "Other"}
          className={cn(
            "flex items-center justify-center rounded-lg border py-2.5 text-center transition-colors",
            !isSelectedInTiles && value
              ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
              : "border-dashed border-input bg-background hover:bg-accent hover:text-accent-foreground"
          )}
        >
          {!isSelectedInTiles && selectedCategory ? (
            <span className="text-lg leading-none">{selectedCategory.icon || "·"}</span>
          ) : (
            <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      </div>

      {/* Full category search dialog */}
      <Dialog open={otherOpen} onOpenChange={setOtherOpen}>
        <DialogContent className="max-w-sm p-0 gap-0">
          <DialogTitle className="sr-only">Select category</DialogTitle>
          <Command>
            <CommandInput placeholder="Search categories..." />
            <CommandList className="max-h-64">
              <CommandEmpty>No category found.</CommandEmpty>
              {groups.map(({ heading, options }) => (
                <CommandGroup key={heading} heading={heading}>
                  {options.map((option) => (
                    <CommandItem
                      key={option.id}
                      value={option.id}
                      keywords={[option.name]}
                      onSelect={() => {
                        onValueChange(option.id)
                        setOtherOpen(false)
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          value === option.id ? "opacity-100" : "opacity-0"
                        )}
                      />
                      {option.icon && <span className="mr-2">{option.icon}</span>}
                      {option.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  )
}
