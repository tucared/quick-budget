import { describe, it, expect } from "vitest"
import {
  cents, convert, formatChoice, formatExact, formatInCurrency, formatLeft, formatPlain, formatSpent, minus, sum, toCents, toDecimal,
} from "@/lib/money"

const NARROW = "\u202f"

describe("in and out", () => {
  it("is exact for every cent, both ways", () => {
    for (let count = -100_000; count <= 100_000; count++) {
      const amount = cents(count)
      if (toCents(toDecimal(amount)) !== amount) throw new Error(`${count} changed`)
      if (toCents(toDecimal(amount).toFixed(2)) !== amount) throw new Error(`${count} as text changed`)
    }
  })

  it("takes what the database gives: numbers, text and null", () => {
    expect([toCents(12.34), toCents("12.34"), toCents(null), toCents(-0.1)]).toEqual([1234, 1234, 0, -10])
  })

  it("refuses a decimal amount where cents are meant", () => {
    expect(() => cents(12.34)).toThrow("Not a whole number of cents")
    expect(() => cents(NaN)).toThrow()
  })

  it("adds up without the noise of decimals", () => {
    expect(0.1 + 0.2 - 0.3).not.toBe(0)
    expect(minus(sum([toCents(0.1), toCents(0.2)]), toCents(0.3))).toBe(0)
  })
})

describe("convert", () => {
  it("rounds to the nearest cent, half a cent up", () => {
    expect(convert(cents(5555), 0.189)).toBe(1050) // 10.49895
    expect(convert(cents(1005), 0.1)).toBe(101)
  })

  it("rounds a refund like the expense it undoes", () => {
    for (const amount of [1005, 5555, 1]) {
      expect(convert(cents(-amount), 0.1)).toBe(0 - convert(cents(amount), 0.1))
    }
  })

  it("never gives a negative zero", () => {
    expect(Object.is(convert(cents(-1), 0.1), 0)).toBe(true)
  })
})

describe("what is shown", () => {
  it.each([
    [123456, `1${NARROW}234,56`],
    [100000000, `1${NARROW}000${NARROW}000,00`],
    [5, "0,05"],
    [0, "0,00"],
    [-2350, "−23,50"],
  ])("%s cents exactly", (amount, text) => {
    expect(formatExact(cents(amount))).toBe(text)
  })

  it("never shows more left than there is, nor less overspent", () => {
    expect([2999, 99, 0, -1, -2350].map((a) => formatLeft(cents(a)))).toEqual(["29", "0", "0", "−1", "−24"])
  })

  it("adds up to a whole plan: spent rounds up, left rounds down", () => {
    const plan = 2000
    for (const spent of [0, 1, 99, 100, 124972, 250001]) {
      const read = (text: string) => Number(text.replace(NARROW, "").replace("−", "-"))
      expect(read(formatSpent(cents(spent))) + read(formatLeft(cents(plan * 100 - spent)))).toBe(plan)
    }
  })

  it("leaves out cents that say nothing in a choice", () => {
    expect([5000, 1250, 0].map((a) => formatChoice(cents(a)))).toEqual(["50", "12,50", "0"])
  })

  it("copies as a spreadsheet reads it", () => {
    expect([123456750, -1230].map((a) => formatPlain(cents(a)))).toEqual(["1234567.50", "-12.30"])
  })

  it("names another currency by its symbol, or else its code", () => {
    expect(formatInCurrency(cents(9300), "BRL")).toBe(`R$${NARROW}93,00`)
    expect(formatInCurrency(cents(9300), "CHF")).toBe(`CHF${NARROW}93,00`)
  })
})
