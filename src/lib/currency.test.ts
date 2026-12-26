import { describe, it, expect, vi, afterEach } from "vitest"
import { formatCurrency, formatNumber, toPlainAmount, fetchConversionRate } from "@/lib/currency"

describe("toPlainAmount", () => {
  it("uses a decimal point and no thousands separator", () => {
    expect(toPlainAmount(1234567.5)).toBe("1234567.50")
  })

  it("keeps the sign of a refund", () => {
    expect(toPlainAmount(-12.3)).toBe("-12.30")
  })

  it("hides the rounding noise of a sum", () => {
    expect(toPlainAmount(0.1 + 0.2)).toBe("0.30")
    expect(toPlainAmount(0.1 + 0.2 - 0.3 - 0.0001)).toBe("0.00")
  })
})

describe("formatNumber", () => {
  it("formats positive integer with default 2 decimals", () => {
    expect(formatNumber(1234)).toBe("1 234,00")
  })

  it("formats zero", () => {
    expect(formatNumber(0)).toBe("0,00")
  })

  it("formats negative number", () => {
    expect(formatNumber(-1234.56)).toBe("-1 234,56")
  })

  it("formats negative integer", () => {
    expect(formatNumber(-123)).toBe("-123,00")
  })

  it("formats large number with multiple thousand separators", () => {
    expect(formatNumber(1234567.89)).toBe("1 234 567,89")
  })

  it("formats large negative number", () => {
    expect(formatNumber(-1234567.89)).toBe("-1 234 567,89")
  })

  it("formats with decimals=0 (no comma, no decimal part)", () => {
    expect(formatNumber(1234.56, 0)).toBe("1 235")
  })

  it("formats with decimals=4", () => {
    expect(formatNumber(0.5, 4)).toBe("0,5000")
  })

  it("formats sub-thousand value without separator", () => {
    expect(formatNumber(99.5)).toBe("99,50")
  })
})

describe("formatCurrency", () => {
  it("prefixes EUR with € by default", () => {
    expect(formatCurrency(1234.56)).toBe("€1 234,56")
  })

  it("prefixes BRL with R$", () => {
    expect(formatCurrency(1234.56, 2, "BRL")).toBe("R$1 234,56")
  })

  it("prefixes USD with $", () => {
    expect(formatCurrency(1234.56, 2, "USD")).toBe("$1 234,56")
  })

  it("prefixes GBP with £", () => {
    expect(formatCurrency(1234.56, 2, "GBP")).toBe("£1 234,56")
  })

  it("falls back to the currency code itself for unknown codes", () => {
    expect(formatCurrency(1234.56, 2, "CHF")).toBe("CHF1 234,56")
  })

  it("respects custom decimals", () => {
    expect(formatCurrency(1234.56, 0)).toBe("€1 235")
  })

  it("handles zero", () => {
    expect(formatCurrency(0)).toBe("€0,00")
  })

  it("places minus sign before the currency symbol for negatives", () => {
    expect(formatCurrency(-1234.56)).toBe("-€1 234,56")
  })

  it("places minus sign before symbol for non-EUR currencies too", () => {
    expect(formatCurrency(-50, 2, "BRL")).toBe("-R$50,00")
    expect(formatCurrency(-50, 2, "USD")).toBe("-$50,00")
  })

  it("has no minus sign for an amount that rounds to zero", () => {
    expect(formatCurrency(-0)).toBe("€0,00")
    expect(formatCurrency(-0.004)).toBe("€0,00")
    expect(formatCurrency(-0.4, 0)).toBe("€0")
    expect(formatCurrency(-0.006)).toBe("-€0,01")
  })
})

describe("fetchConversionRate", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubRoute(answer: { base?: string; rate: number | null } | Error) {
    const fetchMock = vi.fn(async (_url: string) => {
      if (answer instanceof Error) throw answer
      return { ok: true, json: async () => answer } as Response
    })
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }

  it("is 1 for the base currency itself, without asking", async () => {
    const fetchMock = stubRoute({ rate: null })
    expect(await fetchConversionRate("SEK", "SEK", "2026-06-15")).toEqual({ rate: 1, isFallback: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("asks once for the rate into the base currency", async () => {
    const fetchMock = stubRoute({ base: "GBP", rate: 0.136752 })
    expect(await fetchConversionRate("BRL", "GBP", "2026-06-15")).toEqual({ rate: 0.136752, isFallback: false })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/exchange-rates?currency=BRL&base=GBP&date=2026-06-15",
    ])
  })

  it.each([
    ["there is no rate", { rate: null }],
    ["the route can't be reached", new Error("offline")],
    ["the route is an old one, which ignores the base", { rate: 0.34 }],
  ])("falls back to the listed rates when %s, and says so", async (_, answer) => {
    stubRoute(answer)
    expect(await fetchConversionRate("BRL", "EUR", "2026-06-15")).toEqual({ rate: 0.17, isFallback: true })
    expect(await fetchConversionRate("BRL", "GBP", "2026-06-15")).toEqual({ rate: 0.145299, isFallback: true })
  })

  it.each([
    ["SEK", "EUR"],
    ["EUR", "SEK"],
    ["BRL", "SEK"],
    ["SEK", "NOK"],
  ])("has no rate from %s to %s rather than an invented one, when one isn't listed", async (from, base) => {
    stubRoute({ base, rate: null })
    expect(await fetchConversionRate(from, base, "2026-06-15")).toBeNull()
    stubRoute({ rate: 1 }) // from the old route
    expect(await fetchConversionRate(from, base, "2026-06-15")).toBeNull()
  })
})
