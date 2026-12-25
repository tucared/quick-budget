"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Copy, X } from "lucide-react"
import { toPlainAmount } from "@/lib/currency"

interface CopyAmountButtonProps {
  amount: number
  /** What the amount is, for screen readers: "Copy {label}". */
  label: string
}

/**
 * Copies an amount as a plain number, to paste into the financial journal.
 * The negative margins give it a finger-sized tap area without making the
 * line it sits on taller.
 */
export function CopyAmountButton({ amount, label }: CopyAmountButtonProps) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    let outcome: "copied" | "failed" = "copied"
    try {
      await navigator.clipboard.writeText(toPlainAmount(amount))
    } catch {
      outcome = "failed"
    }
    setResult(outcome)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setResult(null), 1500)
  }

  const Icon = result === "copied" ? Check : result === "failed" ? X : Copy

  return (
    <button
      type="button"
      // The card around it can be clickable too, by tap and by keyboard.
      onClick={(e) => { e.stopPropagation(); void copy() }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={result === "copied" ? "Copied" : result === "failed" ? "Could not copy" : `Copy ${label}`}
      className={`-my-3 inline-flex size-10 shrink-0 items-center justify-center rounded transition-colors ${
        result === "failed" ? "text-destructive" : "text-muted-foreground hover:text-foreground"
      }`}
    >
      <Icon className="size-3.5" />
    </button>
  )
}
