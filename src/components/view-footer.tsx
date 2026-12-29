import type { ReactNode } from "react"

/** The main button of a view: always in sight, above the tab bar or the keyboard. */
export function ViewFooter({ children }: { children: ReactNode }) {
  return (
    <div
      className="sticky bg-background py-3"
      // Safari keeps the page as high with the keyboard as without it.
      style={{ bottom: "max(3.5rem, calc(100dvh - var(--visible-vh, 100dvh)))" }}
    >
      {children}
    </div>
  )
}
