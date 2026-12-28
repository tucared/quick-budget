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

/**
 * An amount, typed like on a calculator: digits come in from the right, so "1500"
 * is 15,00, and the cursor stays on the right edge.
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
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !onEnter) return
        e.preventDefault()
        onEnter()
      }}
      className={cn("w-full min-w-0 bg-transparent text-right outline-hidden placeholder:text-border", className)}
    />
  )
}
