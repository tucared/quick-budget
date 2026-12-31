"use client"

import { useEffect, useRef } from "react"
import { listenToPrivateTopic } from "@/lib/client/realtime"
import { useUser } from "@/lib/contexts/user-context"

export type ExpenseChangeEvent = {
  type: "INSERT" | "UPDATE" | "DELETE"
  new?: unknown
  old?: unknown
}

export type ExpenseChangeCallback = (event: ExpenseChangeEvent) => void

/**
 * Subscribe to real-time expense changes for the current user's household.
 * Backed by a Postgres trigger that calls realtime.broadcast_changes() —
 * postgres_changes is broken on this project. `onMissed` runs when changes may have
 * been missed, because the connection was lost.
 */
export function useExpenseSubscription(
  callback: ExpenseChangeCallback,
  onMissed: () => void
) {
  const { user } = useUser()
  const callbackRef = useRef(callback)
  const onMissedRef = useRef(onMissed)

  useEffect(() => {
    callbackRef.current = callback
    onMissedRef.current = onMissed
  }, [callback, onMissed])

  useEffect(() => {
    if (!user?.householdId) return

    return listenToPrivateTopic(`expenses_household_${user.householdId}`, (payload) => {
      const p = payload as {
        operation?: string
        record?: unknown
        old_record?: unknown
      }
      if (p.operation !== "INSERT" && p.operation !== "UPDATE" && p.operation !== "DELETE") return
      callbackRef.current({
        type: p.operation,
        new: p.record,
        old: p.old_record,
      })
    }, () => onMissedRef.current())
  }, [user?.householdId])
}
