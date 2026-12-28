import type { ReactNode } from "react"
import Link from "next/link"
import { PaceBar } from "@/components/ui/pace-bar"
import type { PaceBar as Bar, Tone } from "@/lib/pace"
import { cn } from "@/lib/utils"

export const TONE_TEXT: Record<Tone, string> = { neutral: "", ahead: "text-ahead", over: "text-over" }

interface RowProps {
  /** Before the title: an emoji, a date, or a check. */
  lead?: ReactNode
  title: string
  /** Small and grey after the title. */
  note?: ReactNode
  /** Small and grey before the amount: the amount as it was, or in another currency. */
  aside?: string
  /** On the right edge, as every amount. */
  amount?: ReactNode
  tone?: Tone
  /** Makes the line under the row the bar of a plan. */
  bar?: Bar
  onClick?: () => void
  href?: string
  /** For a row that picks something: whether it is picked. */
  checked?: boolean
}

/** The one list element: a category, an expense, a source of money, a setting. */
export function Row({ lead, title, note, aside, amount, tone = "neutral", bar, onClick, href, checked }: RowProps) {
  const className = cn(
    "relative flex w-full items-center gap-2 text-left",
    bar ? "min-h-12 pb-1" : "min-h-11 border-b",
    (onClick || href) && "hover:bg-muted/60"
  )
  const content = (
    <>
      {lead}
      <span className="min-w-0 flex-1 truncate">
        {title}
        {note && <span className="ml-2 text-xs text-muted-foreground">{note}</span>}
      </span>
      {(aside || amount) && (
        <span className="flex shrink-0 items-baseline gap-1 whitespace-nowrap">
          {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
          {amount && <span className={TONE_TEXT[tone]}>{amount}</span>}
        </span>
      )}
      {bar && <PaceBar bar={bar} tone={tone} className="absolute inset-x-0 bottom-1" />}
    </>
  )

  if (href) return <Link href={href} className={className}>{content}</Link>
  if (!onClick) return <div className={className}>{content}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      className={className}
      {...(checked !== undefined && { role: "checkbox", "aria-checked": checked })}
    >
      {content}
    </button>
  )
}

export function Emoji({ children }: { children: string }) {
  return <span aria-hidden className="w-6 shrink-0 leading-none">{children}</span>
}

/** Small and grey, above what it names. */
export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-6 items-center justify-between text-xs text-muted-foreground">
      <h2>{children}</h2>
      {action}
    </div>
  )
}
