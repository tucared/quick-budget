import { describe, expect, it } from "vitest"
import { answered, askedFor, isNewest, isStale, openedAnother, openingAnother, refreshed, startOrder } from "./load-order"

const start = startOrder(false)

describe("load order", () => {
  it("is stale from the news until a load asked for after it", () => {
    const loading = askedFor(start, 1)
    const news = askedFor(loading, 2)
    const early = answered(news, 1)!
    expect(isStale(early)).toBe(true)
    expect(isStale(answered(askedFor(early, 3), 3)!)).toBe(false)
  })

  it("never goes back to an older answer", () => {
    const now = answered(askedFor(askedFor(start, 1), 2), 2)!
    expect(answered(now, 1)).toBeNull()
    expect(isStale(now)).toBe(false)
  })

  it("tells only of the newest load that it failed", () => {
    const now = askedFor(askedFor(start, 1), 2)
    expect(isNewest(now, 1)).toBe(false)
    expect(isNewest(now, 2)).toBe(true)
  })

  it("stays stale during a save, whatever is answered", () => {
    const saving = { ...start, saving: true }
    expect(isStale(answered(askedFor(saving, 1), 1)!)).toBe(true)
  })

  it("is stale with a page that Next kept, until a load", () => {
    expect(isStale(startOrder(true))).toBe(true)
    expect(isStale(refreshed(start, true))).toBe(true)
    expect(isStale(answered(askedFor(startOrder(true), 1), 1)!)).toBe(false)
  })
})

describe("another month", () => {
  it("is stale when there was news while it opened", () => {
    expect(isStale(openedAnother(openingAnother(askedFor(start, 1)), false))).toBe(false)
    expect(isStale(openedAnother(askedFor(openingAnother(start), 1), false))).toBe(true)
  })

  it("ignores what was asked for on an earlier visit", () => {
    const back = openedAnother(openingAnother(openedAnother(openingAnother(askedFor(start, 1)), false)), false)
    expect(answered(back, 1)).toBeNull()
  })
})
