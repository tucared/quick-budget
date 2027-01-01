"use client"

import { useState } from "react"
import { changedAmounts, type AmountChanges, type AmountValues } from "@/lib/amounts"

/** The amounts of a form with a monthly target and one amount per category. */
export interface Amounts extends AmountValues {
  setTargetCents: (cents: number) => void
  setCents: (categoryId: string, cents: number) => void
  /** What to save: the changes since the form started. */
  changes: () => AmountChanges
}

export function useAmounts(initial: () => AmountValues): Amounts {
  const [start] = useState(initial)
  const [targetCents, setTargetCents] = useState(start.targetCents)
  const [cents, setAll] = useState(start.cents)
  const setCents = (categoryId: string, value: number) => setAll((prev) => ({ ...prev, [categoryId]: value }))
  const changes = () => changedAmounts(start, { targetCents, cents })

  return { targetCents, cents, setTargetCents, setCents, changes }
}
