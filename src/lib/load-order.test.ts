import { describe, expect, it } from "vitest"
import { answered, askedFor, isNewest, startOrder } from "./load-order"

const twoAsked = askedFor(askedFor(startOrder(), 1), 2)

describe("load order", () => {
  it("never goes back to an older answer", () => {
    expect(answered(answered(twoAsked, 2)!, 1)).toBeNull()
  })

  it("shows an older answer while the newest is still to come", () => {
    expect(answered(twoAsked, 1)).toEqual({ asked: 2, shown: 1 })
  })

  it("tells only of the newest load that it failed", () => {
    expect(isNewest(twoAsked, 1)).toBe(false)
    expect(isNewest(twoAsked, 2)).toBe(true)
  })
})
