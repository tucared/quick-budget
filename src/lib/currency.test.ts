import { describe, it, expect, vi, afterEach } from "vitest"
import { fetchConversionRate } from "@/lib/currency"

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
