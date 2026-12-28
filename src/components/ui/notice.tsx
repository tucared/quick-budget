import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Something went wrong, or needs attention, in the words to show. */
export function Notice({ tone = "over", children }: { tone?: "over" | "ahead"; children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className={cn("py-2 text-xs", tone === "over" ? "text-over" : "text-ahead")}>
      {children}
    </p>
  )
}
