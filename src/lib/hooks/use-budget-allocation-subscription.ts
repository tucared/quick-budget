"use client"

import { useEffect, useRef } from "react"
import { listenToPrivateTopic } from "@/lib/client/realtime"
import { useUser } from "@/lib/contexts/user-context"

export type BudgetAllocationChangeCallback = () => void

/**
 * Subscribe to real-time budget_allocations changes for the current household.
 * Backed by a Postgres trigger that calls realtime.broadcast_changes() —
 * postgres_changes is broken on this project. `onMissed` runs when changes may have
 * been missed, because the connection was lost.
 */
export function useBudgetAllocationSubscription(
  callback: BudgetAllocationChangeCallback,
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

    return listenToPrivateTopic(
      `budget_allocations_household_${user.householdId}`,
      () => callbackRef.current(),
      () => onMissedRef.current()
    )
  }, [user?.householdId])
}
