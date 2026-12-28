"use client"

import { useRef, useState, type RefObject } from "react"
import { Check } from "lucide-react"
import { AmountInput } from "@/components/ui/amount-input"
import { DatePicker } from "@/components/ui/date-picker"
import { Notice } from "@/components/ui/notice"
import { Choice, Field, Panel } from "@/components/ui/panel"
import { Emoji, Row } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import { useCurrencies } from "@/lib/contexts/user-context"
import type { CategoryImpact } from "@/lib/expense-impact"
import type { ExpenseDraft } from "@/lib/hooks/use-expense-draft"
import { formatExact, formatInCurrency, formatLeft } from "@/lib/money"
import type { Category } from "@/lib/types"

/** The categories with a button of their own. The others are one tap further. */
export const TILES = 7

interface ExpensePanelProps {
  form: ExpenseDraft
  categories: Category[]
  amountRef: RefObject<HTMLInputElement | null>
  autoFocus?: boolean
}

/**
 * The fields of an expense, and below them what saving does. The fields never move:
 * what depends on them comes after.
 */
export function ExpensePanel({ form, categories, amountRef, autoFocus }: ExpensePanelProps) {
  const { draft, change, converted, effect, overflow, error, notice } = form
  const { baseCurrency, secondaryCurrency } = useCurrencies()
  const [picking, setPicking] = useState(false)
  const descriptionRef = useRef<HTMLInputElement>(null)

  const tiles = categories.slice(0, TILES)
  const other = effect && !tiles.some((c) => c.id === effect.categoryId) ? effect : null

  return (
    <>
      <Panel className="grid-cols-4">
        <div role="group" aria-label="Currency" className="grid gap-px text-xs">
          {[baseCurrency, secondaryCurrency].map((currency) => (
            <Choice
              key={currency}
              on={draft.currency === currency}
              onClick={() => {
                change({ currency })
                // Often picked first, or halfway the amount: typing goes on.
                amountRef.current?.focus()
              }}
            >
              {currency}
            </Choice>
          ))}
        </div>
        <Field className="col-span-3 flex-col justify-center">
          <AmountInput
            ref={amountRef}
            label="Amount"
            autoFocus={autoFocus}
            value={draft.amount}
            onChange={(amount) => change({ amount })}
            onEnter={() => descriptionRef.current?.focus()}
            className="text-big"
          />
          {converted !== null && (
            <span className="self-end text-xs text-muted-foreground">
              {formatInCurrency(converted, baseCurrency)}
            </span>
          )}
        </Field>
        {tiles.map((category) => (
          <Choice
            key={category.id}
            on={category.id === draft.categoryId}
            aria-label={category.name}
            title={category.name}
            onClick={() => change({ categoryId: category.id })}
          >
            {category.icon}
          </Choice>
        ))}
        <Choice on={other !== null} aria-label={other ? `Other category: ${other.name}` : "Other category"} onClick={() => setPicking(true)}>
          {other?.icon || "…"}
        </Choice>
        <Field className="col-span-4">
          <input
            ref={descriptionRef}
            className="h-12 w-full min-w-0 bg-transparent placeholder:text-muted-foreground"
            placeholder="Description"
            aria-label="Description"
            enterKeyHint="done"
            autoComplete="off"
            maxLength={500}
            value={draft.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </Field>
        <DatePicker date={draft.date} onDateChange={(date) => change({ date })} className="col-span-2" />
        <Choice on={draft.isCash} className="col-span-2" onClick={() => change({ isCash: !draft.isCash })}>
          Cash
        </Choice>
      </Panel>

      {/* Keeps its height without a category, so that Save stays where it is. */}
      <div className="min-h-12 pt-1">
        {effect && <Row title={effect.name} {...changeOf(effect.amounts)} />}
        {overflow && (
          <Row
            lead={
              <Panel role="group" aria-label="Who pays what is above the cap" className="my-2 grid-flow-col">
                {overflow.allowances.map((allowance) => (
                  <Choice
                    key={allowance.id}
                    on={overflow.paidBy?.categoryId === allowance.id}
                    aria-label={allowance.name}
                    className="w-11"
                    onClick={() => overflow.pick(allowance.id)}
                  >
                    {allowance.icon}
                  </Choice>
                ))}
              </Panel>
            }
            title={`${overflow.paidBy ? "pays" : "can pay"} ${formatExact(overflow.amount)}`}
            {...changeOf(overflow.paidBy?.amounts ?? null)}
          />
        )}
      </div>

      <Notice>{error}</Notice>
      <Notice tone="ahead">{notice}</Notice>

      <Sheet open={picking} onOpenChange={setPicking} title="Category">
        {categories.map((category) => (
          <Row
            key={category.id}
            lead={<Emoji>{category.icon}</Emoji>}
            title={category.name}
            checked={category.id === draft.categoryId}
            amount={category.id === draft.categoryId ? <Check className="size-4" /> : undefined}
            onClick={() => {
              change({ categoryId: category.id })
              setPicking(false)
            }}
          />
        ))}
      </Sheet>
    </>
  )
}

/** "97 → 87": what is left now, and after saving. */
function changeOf(amounts: CategoryImpact | null) {
  if (!amounts) return { bar: { filled: 0, excessTo: 0, today: null } }
  const before = formatLeft(amounts.before.left)
  const after = formatLeft(amounts.after.left)
  return {
    aside: before === after ? undefined : `${before} →`,
    amount: after,
    tone: amounts.after.tone,
    bar: amounts.after.bar,
  }
}
