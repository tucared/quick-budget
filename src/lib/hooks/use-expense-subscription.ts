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
 * postgres_changes is broken on this project.
 */
export function useExpenseSubscription(
  callback: ExpenseChangeCallback,
  enabled = true
) {
  const { user } = useUser()
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled || !user?.householdId) return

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
    })
  }, [enabled, user?.householdId])
}
