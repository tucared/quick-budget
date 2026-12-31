"use client"

import { useEffect, useRef } from "react"
import { listenToPrivateTopic } from "@/lib/client/realtime"
import { useUser } from "@/lib/contexts/user-context"

/**
 * Subscribe to real-time changes to a table's rows of the current household.
 * Backed by a Postgres trigger that calls realtime.broadcast_changes() —
 * postgres_changes is broken on this project. Changes to `monthly_budget_targets`
 * come with those to `budget_allocations`.
 *
 * `onMissed` runs when changes may have been missed, because the connection was lost.
 */
export function useHouseholdTopic(
  table: "expenses" | "budget_allocations",
  onBroadcast: (payload: unknown) => void,
  onMissed: () => void
) {
  const { user } = useUser()
  const onBroadcastRef = useRef(onBroadcast)
  const onMissedRef = useRef(onMissed)

  useEffect(() => {
    onBroadcastRef.current = onBroadcast
    onMissedRef.current = onMissed
  }, [onBroadcast, onMissed])

  useEffect(() => {
    if (!user?.householdId) return

    return listenToPrivateTopic(
      `${table}_household_${user.householdId}`,
      (payload) => onBroadcastRef.current(payload),
      () => onMissedRef.current()
    )
  }, [table, user?.householdId])
}
