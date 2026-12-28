import { Emoji, Row } from "@/components/ui/row"
import type { CategoryBudget } from "@/lib/budget-month"
import { formatLeft } from "@/lib/money"
import type { Tone } from "@/lib/pace"

const SPOKEN: Record<Tone, string> = { neutral: "left", ahead: "left, above pace", over: "overspent" }

/** What is left in a category, and how that compares with the plan. */
export function CategoryRow({ category, onClick }: { category: CategoryBudget; onClick: () => void }) {
  return (
    <Row
      lead={<Emoji>{category.icon}</Emoji>}
      title={category.name}
      amount={
        <>
          {formatLeft(category.left)}
          <span className="sr-only"> {SPOKEN[category.tone]}</span>
        </>
      }
      tone={category.tone}
      bar={category.bar}
      onClick={onClick}
    />
  )
}
