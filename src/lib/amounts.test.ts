import { describe, it, expect } from "vitest"
import { changedAmounts } from "@/lib/amounts"

const opened = { targetCents: 50000, cents: { groceries: 30000, dining: 10000, gifts: 0 } }
const changes = (cents: Record<string, number>, targetCents = opened.targetCents) =>
  changedAmounts(opened, { targetCents, cents: { ...opened.cents, ...cents } })

describe("changedAmounts", () => {
  it("is empty when nothing was changed", () => {
    expect(changes({})).toEqual({ amounts: [], target: {} })
  })

  it("has only the changed categories, no longer in cents", () => {
    expect(changes({ dining: 12345 })).toEqual({ amounts: [{ category_id: "dining", amount: 123.45 }], target: {} })
  })

  it("has an amount that was removed as 0, which deletes it", () => {
    expect(changes({ dining: 0 }).amounts).toEqual([{ category_id: "dining", amount: 0 }])
  })

  it("has an amount that was set for the first time", () => {
    expect(changes({ gifts: 2000 }).amounts).toEqual([{ category_id: "gifts", amount: 20 }])
  })

  it("sets a changed target, and clears a removed one", () => {
    expect(changes({}, 60050)).toEqual({ amounts: [], target: { p_target_amount: 600.5 } })
    expect(changes({}, 0)).toEqual({ amounts: [], target: { p_clear_target: true } })
  })

  it("leaves the target alone when there was none and none was typed", () => {
    const none = { targetCents: 0, cents: {} }
    expect(changedAmounts(none, none).target).toEqual({})
  })
})
