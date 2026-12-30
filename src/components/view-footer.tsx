import { useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { FOOTER_ID } from "@/lib/app-shell"

const never = () => () => {}

/** The main button of a view, in a bar of the app's frame: always in the same place, and never over the content. */
export function ViewFooter({ children }: { children: ReactNode }) {
  const bar = useSyncExternalStore(never, () => document.getElementById(FOOTER_ID), () => null)
  return (
    bar &&
    createPortal(
      <div className="border-t">
        <div className="max-w-2xl mx-auto px-4 py-3">{children}</div>
      </div>,
      bar
    )
  )
}
