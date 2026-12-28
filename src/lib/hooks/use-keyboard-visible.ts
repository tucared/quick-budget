"use client"

import { useState, useEffect } from "react"

/**
 * Detects whether the mobile virtual keyboard is open by comparing
 * visualViewport height to window.innerHeight.
 * Also sets CSS custom properties on documentElement, for sheet.tsx: --visible-vh is
 * the height above the keyboard, and --visible-bottom where that ends. They differ
 * when Safari moves the page up for the keyboard. (iOS Safari ignores dvh then.)
 */
export function useKeyboardVisible() {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    const update = () => {
      const ratio = viewport.height / window.innerHeight
      setIsKeyboardVisible(ratio < 0.75)
      // Set a CSS custom property that tracks the real visible height
      document.documentElement.style.setProperty(
        "--visible-vh",
        `${viewport.height}px`
      )
      document.documentElement.style.setProperty(
        "--visible-bottom",
        `${viewport.offsetTop + viewport.height}px`
      )
    }

    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
      document.documentElement.style.removeProperty("--visible-vh")
      document.documentElement.style.removeProperty("--visible-bottom")
    }
  }, [])

  return isKeyboardVisible
}
