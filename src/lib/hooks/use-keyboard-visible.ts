"use client"

import { useState, useEffect } from "react"

const isTyping = () => !!document.activeElement?.matches("input, textarea")

/**
 * Whether the phone's keyboard is open: something is being typed in, and the visible
 * part of the page became much lower than it was. Not compared to the window: on
 * Android that shrinks along.
 *
 * While it is open, --visible-vh holds the height that is left, because Safari
 * leaves the keyboard out of dvh.
 */
export function useKeyboardVisible() {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    let full = { width: 0, height: 0 }

    const update = () => {
      if (viewport.scale > 1.01) return // zoomed in, which also makes it lower
      if (viewport.width !== full.width) full = { width: viewport.width, height: 0 }
      full.height = Math.max(full.height, viewport.height)

      const isOpen = viewport.height < full.height * 0.75 && isTyping()
      setIsKeyboardVisible(isOpen)
      if (isOpen) root.style.setProperty("--visible-vh", `${viewport.height}px`)
      else root.style.removeProperty("--visible-vh")
    }

    update()
    viewport.addEventListener("resize", update)
    return () => {
      viewport.removeEventListener("resize", update)
      root.style.removeProperty("--visible-vh")
    }
  }, [])

  return isKeyboardVisible
}
