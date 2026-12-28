"use client"

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useRouter } from "next/navigation"
import { GripVertical } from "lucide-react"
import { TILES } from "@/components/expense-panel"
import { Notice } from "@/components/ui/notice"
import { Emoji, SectionLabel } from "@/components/ui/row"
import { orderCategories } from "@/lib/client/data"
import { getErrorMessage } from "@/lib/error-handler"
import { moveItem } from "@/lib/reorder"
import { createClient } from "@/lib/supabase"
import type { Category } from "@/lib/types"
import { cn } from "@/lib/utils"

/** The height of a row: how far to drag for one place. */
const ROW = 44

/** The household's own order, for every screen. Each move is saved at once. */
export function CategoryOrder({ initialCategories }: { initialCategories: Category[] }) {
  const router = useRouter()
  const [shared, setShared] = useState(() => initialCategories.filter((c) => !c.exclude_from_budget_total))
  const [allowances, setAllowances] = useState(() => initialCategories.filter((c) => c.exclude_from_budget_total))
  const [error, setError] = useState("")
  // Saves one after another: of two at once, the older could be stored last.
  const queue = useRef(Promise.resolve())

  function save(order: Category[]) {
    queue.current = queue.current.then(async () => {
      const { error: failed } = await orderCategories(createClient(), order.map((c) => c.id))
      setError(failed ? `This order isn't saved. ${getErrorMessage(failed)}` : "")
      // The other pages were loaded in the old order.
      if (!failed) router.refresh()
    })
  }

  return (
    <>
      <p className="pb-4 text-xs text-muted-foreground">
        Drag them into the order you want, for everyone in your household. The first {TILES} get a button when you
        log an expense.
      </p>
      <Notice>{error}</Notice>
      <SectionLabel>Shared categories</SectionLabel>
      <Sortable
        categories={shared}
        onMove={(order) => {
          setShared(order)
          save([...order, ...allowances])
        }}
      />
      {allowances.length > 0 && (
        <div className="mt-6">
          <SectionLabel>Allowances</SectionLabel>
          <Sortable
            categories={allowances}
            onMove={(order) => {
              setAllowances(order)
              save([...shared, ...order])
            }}
          />
        </div>
      )}
    </>
  )
}

function Sortable({ categories, onMove }: { categories: Category[]; onMove: (order: Category[]) => void }) {
  const [drag, setDrag] = useState<{ from: number; startY: number; offset: number } | null>(null)
  const to = drag ? drag.from + Math.round(drag.offset / ROW) : 0

  const handle = (from: number) => ({
    onPointerDown: (e: PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ from, startY: e.clientY, offset: 0 })
    },
    onPointerMove: (e: PointerEvent) => {
      setDrag((now) => now && { ...now, offset: e.clientY - now.startY })
    },
    onPointerUp: () => {
      setDrag(null)
      if (drag && to !== drag.from) onMove(moveItem(categories, drag.from, to))
    },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e: KeyboardEvent) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]
      if (!step) return
      e.preventDefault()
      if (from + step >= 0 && from + step < categories.length) onMove(moveItem(categories, from, from + step))
    },
  })

  // How far a row makes room for the dragged one.
  const shift = (index: number) => {
    if (!drag || index === drag.from) return 0
    if (index > drag.from && index <= to) return -ROW
    if (index < drag.from && index >= to) return ROW
    return 0
  }

  return (
    <ul>
      {categories.map((category, index) => {
        const isDragged = drag?.from === index
        return (
          <li
            key={category.id}
            style={{ transform: `translateY(${isDragged ? drag.offset : shift(index)}px)` }}
            className={cn(
              "flex h-11 items-center gap-2 border-b bg-background",
              isDragged ? "relative z-10 bg-muted" : drag && "transition-transform"
            )}
          >
            <Emoji>{category.icon}</Emoji>
            <span className="min-w-0 flex-1 truncate">{category.name}</span>
            <button
              type="button"
              aria-label={`Move ${category.name}: place ${index + 1} of ${categories.length}. Use the arrow keys`}
              className="-mr-3.5 grid size-11 cursor-grab touch-none place-items-center text-muted-foreground"
              {...handle(index)}
            >
              <GripVertical className="size-4" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
