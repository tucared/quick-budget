"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { TONE_TEXT } from "@/components/ui/row"
import { formatPlain, type Cents } from "@/lib/money"
import type { Tone } from "@/lib/pace"
import { cn } from "@/lib/utils"

interface Shown {
  label: string
  /** As shown. Copying gives the exact amount. */
  text: string
  amount: Cents
}

/** The one number a screen is about, on the right edge. What explains it is small, on the left. */
export function BigNumber({ main, tone, aside }: { main: Shown; tone: Tone; aside: Shown[] }) {
  return (
    <div className="flex items-end justify-between gap-4 pt-2 pb-4">
      <div className="grid grid-cols-[auto_auto] gap-x-3">
        {aside.map((shown) => (
          <CopyAmount key={shown.label} {...shown} className="col-span-2 grid min-h-6 grid-cols-subgrid items-center">
            {shown.text}
          </CopyAmount>
        ))}
      </div>
      <CopyAmount {...main} className="text-right">
        <span className={cn("mt-1 block text-big whitespace-nowrap", TONE_TEXT[tone])}>{main.text}</span>
      </CopyAmount>
    </div>
  )
}

/** Tapping an amount copies it for the financial journal. Its label says so for a moment. */
function CopyAmount({ label, amount, className, children }: Shown & { className: string; children: ReactNode }) {
  const [result, setResult] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    const outcome = await navigator.clipboard
      .writeText(formatPlain(amount))
      .then(() => "Copied", () => "Can't copy")
    setResult(outcome)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setResult(null), 1500)
  }

  return (
    <button type="button" title="Copy" onClick={copy} className={cn("text-left", className)}>
      <span aria-live="polite" className="text-xs text-muted-foreground">{result ?? label}</span>
      <span>{children}</span>
    </button>
  )
}
