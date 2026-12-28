import type { ButtonHTMLAttributes, LabelHTMLAttributes, HTMLAttributes } from "react"
import { cn } from "@/lib/utils"

/**
 * What a person fills in or picks is a cell of a panel. What they only read is a
 * row (see row.tsx). Give it columns with `grid-cols-*`.
 */
export function Panel({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("grid gap-px overflow-hidden rounded-md border bg-border", className)} {...props} />
}

/** A cell that is on or off. Black is on, everywhere. */
export function Choice({
  on,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "flex min-h-11 min-w-0 items-center justify-center",
        on ? "bg-foreground font-medium text-background" : "bg-background hover:bg-muted",
        className
      )}
      {...props}
    />
  )
}

/** A cell to type in. The whole cell is framed while it has the cursor. */
export function Field({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn(
        "flex min-h-11 min-w-0 cursor-text items-center bg-background px-3 focus-within:shadow-[inset_0_0_0_2px_var(--foreground)] [&_input]:outline-hidden",
        className
      )}
      {...props}
    />
  )
}
