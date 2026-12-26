"use client"

import { useEffect, useRef } from "react"
import { listenToPrivateTopic } from "@/lib/client/realtime"
import { useUser } from "@/lib/contexts/user-context"

export type BudgetAllocationChangeCallback = () => void

/**
 * Subscribe to real-time budget_allocations changes for the current household.
 * Backed by a Postgres trigger that calls realtime.broadcast_changes() —
 * postgres_changes is broken on this project.
 */
export function useBudgetAllocationSubscription(
  callback: BudgetAllocationChangeCallback,
  enabled = true
) {
  const { user } = useUser()
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled || !user?.householdId) return

    return listenToPrivateTopic(`budget_allocations_household_${user.householdId}`, () => {
      callbackRef.current()
    })
  }, [enabled, user?.householdId])
}
