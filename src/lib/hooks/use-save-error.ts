"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"

/** Shows an error in the frame of the app, whichever page is open. */
export const FrameErrorContext = createContext<(message: string) => void>(() => {})

/**
 * The error of a view that saves. Back works while it is saving, so the answer can
 * come when the view is gone: then the frame shows the error, or nobody would know.
 */
export function useSaveError() {
  const showInFrame = useContext(FrameErrorContext)
  const [error, setError] = useState("")
  const isShown = useRef(false)
  useEffect(() => {
    isShown.current = true
    return () => { isShown.current = false }
  }, [])

  const show = useCallback((message: string) => {
    if (isShown.current) setError(message)
    else if (message) showInFrame(`Not saved. ${message}`)
  }, [showInFrame])

  return [error, show] as const
}
