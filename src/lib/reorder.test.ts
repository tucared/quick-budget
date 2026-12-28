import { describe, it, expect } from "vitest"
import { moveItem } from "@/lib/reorder"

describe("moveItem", () => {
  it.each([
    [0, 2, "bcad"],
    [3, 0, "dabc"],
    [1, 1, "abcd"],
    [1, 9, "acdb"],
    [2, -5, "cabd"],
  ])("moves %s to %s", (from, to, result) => {
    expect(moveItem([..."abcd"], from, to).join("")).toBe(result)
  })
})
