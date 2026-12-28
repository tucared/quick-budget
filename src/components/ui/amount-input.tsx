"use client"

import type { Ref } from "react"
import { cents, formatExact, MAX_TYPED, type Cents } from "@/lib/money"
import { cn } from "@/lib/utils"

interface AmountInputProps {
  value: Cents
  onChange: (value: Cents) => void
  label: string
  autoFocus?: boolean
  onEnter?: () => void
  className?: string
  ref?: Ref<HTMLInputElement>
}

/** Leaves a real selection alone, so that all of it can be replaced. */
function cursorToEnd(input: HTMLInputElement) {
  const end = input.value.length
  if (input.selectionStart === input.selectionEnd && input.selectionEnd !== end) input.setSelectionRange(end, end)
}

/**
 * An amount, typed like on a calculator: digits come in from the right, so "1500"
 * is 15,00. A tap in the middle still puts the cursor on the right edge, as that is
 * where the digits come in. Selecting works as usual.
 *
 * It reads the digits of the whole value on every change. Key events don't do:
 * Firefox on Android reports the keyboard's backspace as "Unidentified".
 */
export function AmountInput({ value, onChange, label, autoFocus, onEnter, className, ref }: AmountInputProps) {
  return (
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      autoFocus={autoFocus}
      aria-label={label}
      placeholder="0,00"
      value={value > 0 ? formatExact(value) : ""}
      onChange={(e) => {
        const typed = Number(e.target.value.replace(/\D/g, ""))
        if (typed <= MAX_TYPED) onChange(cents(typed))
      }}
      // After the browser has placed the cursor. Not onSelect: it comes before that.
      onClick={(e) => cursorToEnd(e.currentTarget)}
      onKeyUp={(e) => cursorToEnd(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !onEnter) return
        e.preventDefault()
        onEnter()
      }}
      className={cn("w-full min-w-0 bg-transparent text-right outline-hidden placeholder:text-border", className)}
    />
  )
}
