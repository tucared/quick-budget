"use client"

import { useCallback, useEffect, useRef } from "react"

const DELAY_MS = 300

/**
 * When to load a page's data again. `reloadSoon` waits a moment, so that all that asks
 * for it meanwhile shares one reload: a saved budget broadcasts each changed category
 * on its own. `reloadNow` doesn't wait, and stands in for one that was still waiting.
 *
 * Also reloads soon when the app is in front again. A phone suspends it in the
 * background, and what was broadcast meanwhile is not sent again.
 *
 * `onDue` runs at once when a reload will come soon: what is shown may be old from then.
 */
export function useReloads(reload: () => void, onDue?: () => void) {
  const reloadRef = useRef(reload)
  const onDueRef = useRef(onDue)
  useEffect(() => {
    reloadRef.current = reload
    onDueRef.current = onDue
  }, [reload, onDue])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])

  const reloadNow = useCallback(() => {
    cancel()
    reloadRef.current()
  }, [cancel])

  // Asking again doesn't move the timer: a long burst would put the reload off to its end.
  const reloadSoon = useCallback(() => {
    onDueRef.current?.()
    timer.current ??= setTimeout(reloadNow, DELAY_MS)
  }, [reloadNow])

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") reloadSoon() }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      cancel()
    }
  }, [reloadSoon, cancel])

  return { reloadNow, reloadSoon }
}
