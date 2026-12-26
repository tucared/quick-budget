"use client"

import { useEffect } from "react"

// What the server sent for pages that were on screen before. On Back and Forward,
// Next shows the page it kept, with these same props, and asks the server nothing.
const shownBefore = new WeakSet<object>()

/**
 * Whether Next kept this page. What it holds may then be old: load it again.
 * `fromServer` is an object or array among the page's props.
 *
 * Only the first render with a given `fromServer` tells: later ones always say
 * true. So use it in an effect or a state that changes with `fromServer` alone.
 */
export function useKeptPage(fromServer: object): boolean {
  useEffect(() => {
    shownBefore.add(fromServer)
  }, [fromServer])
  return shownBefore.has(fromServer)
}
