"use client"

import { useState } from "react"

/** The amounts of a form with a monthly target and one amount per category, in cents. */
export interface Amounts {
  targetCents: number
  /** By category id. */
  cents: Record<string, number>
  setTargetCents: (cents: number) => void
  setCents: (categoryId: string, cents: number) => void
}

export function useAmounts(initial: () => Pick<Amounts, "targetCents" | "cents">): Amounts & {
  /** As the form started. */
  initial: Pick<Amounts, "targetCents" | "cents">
} {
  const [start] = useState(initial)
  const [targetCents, setTargetCents] = useState(start.targetCents)
  const [cents, setAll] = useState(start.cents)
  const setCents = (categoryId: string, value: number) => setAll((prev) => ({ ...prev, [categoryId]: value }))

  return { initial: start, targetCents, cents, setTargetCents, setCents }
}
