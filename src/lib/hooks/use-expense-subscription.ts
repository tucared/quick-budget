"use client"

import { useHouseholdTopic } from "@/lib/hooks/use-household-topic"

export type ExpenseChangeEvent = {
  type: "INSERT" | "UPDATE" | "DELETE"
  new?: unknown
  old?: unknown
}

export type ExpenseChangeCallback = (event: ExpenseChangeEvent) => void

/** Subscribe to real-time changes to the household's expenses. See useHouseholdTopic. */
export function useExpenseSubscription(callback: ExpenseChangeCallback, onMissed: () => void) {
  useHouseholdTopic("expenses", (payload) => {
    const p = payload as {
      operation?: string
      record?: unknown
      old_record?: unknown
    }
    if (p.operation !== "INSERT" && p.operation !== "UPDATE" && p.operation !== "DELETE") return
    callback({
      type: p.operation,
      new: p.record,
      old: p.old_record,
    })
  }, onMissed)
}
