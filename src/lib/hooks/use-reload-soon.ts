"use client"

import { useCallback, useEffect, useRef } from "react"

const DELAY_MS = 300

/**
 * Returns a function that asks for `reload` shortly after. All that asks meanwhile
 * shares that one reload: a saved budget broadcasts every category on its own.
 *
 * It asks by itself when the app is in front again. A phone suspends it in the
 * background, and what was broadcast meanwhile is not sent again.
 */
export function useReloadSoon(reload: () => void): () => void {
  const reloadRef = useRef(reload)
  useEffect(() => { reloadRef.current = reload }, [reload])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Later requests don't move the timer: a long burst would put the reload off to its end.
  const reloadSoon = useCallback(() => {
    timer.current ??= setTimeout(() => {
      timer.current = null
      reloadRef.current()
    }, DELAY_MS)
  }, [])

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") reloadSoon() }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [reloadSoon])

  return reloadSoon
}
