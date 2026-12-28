import { describe, it, expect } from "vitest"
import type { ExpenseWithDetails, SplitGroup } from "./types"
import { groupSplitSiblings, partitionSplitSiblings } from "./split-utils"
import { isSplitGroup } from "./types"

function makeExpense(overrides: Partial<ExpenseWithDetails> & { id: string }): ExpenseWithDetails {
  return {
    id: overrides.id,
    logged_by_user_id: "user-1",
    household_id: "hh-1",
    category_id: overrides.category_id ?? "cat-1",
    is_cash: false,
    amount: overrides.amount ?? 10,
    currency: "EUR",
    converted_amount: overrides.converted_amount ?? overrides.amount ?? 10,
    converted_currency: "EUR",
    exchange_rate: 1,
    expense_date: overrides.expense_date ?? "2026-05-15",
    description: overrides.description ?? null,
    split_group_id: overrides.split_group_id ?? null,
    created_at: overrides.created_at ?? "2026-05-15T10:00:00Z",
    updated_at: overrides.updated_at ?? "2026-05-15T10:00:00Z",
  }
}

describe("groupSplitSiblings", () => {
  it("returns non-split rows unchanged", () => {
    const a = makeExpense({ id: "a" })
    const b = makeExpense({ id: "b" })
    const out = groupSplitSiblings([a, b])
    expect(out).toEqual([a, b])
  })

  it("groups adjacent siblings into one SplitGroup", () => {
    const a = makeExpense({ id: "a", split_group_id: "g1", category_id: "cat-dining", amount: 10 })
    const b = makeExpense({ id: "b", split_group_id: "g1", category_id: "cat-allowance", amount: 20 })
    const out = groupSplitSiblings([a, b])
    expect(out).toHaveLength(1)
    expect(isSplitGroup(out[0])).toBe(true)
    const group = out[0] as SplitGroup
    expect(group.splitGroupId).toBe("g1")
    expect(group.siblings.map((s) => s.id)).toEqual(["a", "b"])
  })

  it("groups non-adjacent siblings into one SplitGroup", () => {
    const a = makeExpense({ id: "a", split_group_id: "g1" })
    const middle = makeExpense({ id: "m" })
    const b = makeExpense({ id: "b", split_group_id: "g1" })
    const out = groupSplitSiblings([a, middle, b])
    // First occurrence of g1 (at index 0) emits the group; middle passes through.
    expect(out).toHaveLength(2)
    expect(isSplitGroup(out[0])).toBe(true)
    expect(out[1]).toBe(middle)
  })

  it("emits an orphan singleton split row as a plain expense", () => {
    const orphan = makeExpense({ id: "a", split_group_id: "g1" })
    const out = groupSplitSiblings([orphan])
    expect(out).toEqual([orphan])
    expect(isSplitGroup(out[0])).toBe(false)
  })

  it("preserves the original ordering across mixed input", () => {
    const a = makeExpense({ id: "a" })
    const s1 = makeExpense({ id: "s1", split_group_id: "g1" })
    const s2 = makeExpense({ id: "s2", split_group_id: "g1" })
    const b = makeExpense({ id: "b" })
    const out = groupSplitSiblings([a, s1, s2, b])
    expect(out).toHaveLength(3)
    expect(out[0]).toBe(a)
    expect(isSplitGroup(out[1])).toBe(true)
    expect(out[2]).toBe(b)
  })

  it("emits the group at the position of the first sibling, hiding the second occurrence", () => {
    const head = makeExpense({ id: "head" })
    const s1 = makeExpense({ id: "s1", split_group_id: "g1" })
    const middle = makeExpense({ id: "middle" })
    const s2 = makeExpense({ id: "s2", split_group_id: "g1" })
    const tail = makeExpense({ id: "tail" })
    const out = groupSplitSiblings([head, s1, middle, s2, tail])
    expect(out).toHaveLength(4)
    expect(out[0]).toBe(head)
    expect(isSplitGroup(out[1])).toBe(true)
    expect(out[2]).toBe(middle)
    expect(out[3]).toBe(tail)
  })

  it("passes the 3rd+ rows of an over-populated group through as plain expenses", () => {
    const s1 = makeExpense({ id: "s1", split_group_id: "g1" })
    const s2 = makeExpense({ id: "s2", split_group_id: "g1" })
    const s3 = makeExpense({ id: "s3", split_group_id: "g1" })
    const tail = makeExpense({ id: "tail" })
    const out = groupSplitSiblings([s1, s2, s3, tail])
    // First two siblings form the group; the extra stays visible as a plain
    // expense at its original position — nothing is dropped from the list.
    expect(out).toHaveLength(3)
    expect(isSplitGroup(out[0])).toBe(true)
    expect((out[0] as SplitGroup).siblings.map((s) => s.id)).toEqual(["s1", "s2"])
    expect(out[1]).toBe(s3)
    expect(isSplitGroup(out[1])).toBe(false)
    expect(out[2]).toBe(tail)
  })

  it("keeps extras of an over-populated group in original order across mixed input", () => {
    const s1 = makeExpense({ id: "s1", split_group_id: "g1" })
    const middle = makeExpense({ id: "middle" })
    const s2 = makeExpense({ id: "s2", split_group_id: "g1" })
    const s3 = makeExpense({ id: "s3", split_group_id: "g1" })
    const s4 = makeExpense({ id: "s4", split_group_id: "g1" })
    const out = groupSplitSiblings([s1, middle, s2, s3, s4])
    expect(out).toHaveLength(4)
    expect(isSplitGroup(out[0])).toBe(true)
    expect(out[1]).toBe(middle)
    expect(out[2]).toBe(s3)
    expect(out[3]).toBe(s4)
  })
})

describe("partitionSplitSiblings", () => {
  it("treats the non-allowance sibling as the primary", () => {
    const a = makeExpense({ id: "a", split_group_id: "g1", category_id: "cat-dining", amount: 10 })
    const b = makeExpense({ id: "b", split_group_id: "g1", category_id: "cat-allowance", amount: 20 })
    const group: SplitGroup = { splitGroupId: "g1", siblings: [a, b] }
    const flags = new Map([["cat-dining", false], ["cat-allowance", true]])
    const { primary, overflow } = partitionSplitSiblings(group, flags)
    expect(primary.id).toBe("a")
    expect(overflow.id).toBe("b")
  })

  it("falls back to the larger amount when both siblings have the same exclude flag", () => {
    const a = makeExpense({ id: "a", split_group_id: "g1", category_id: "cat-1", converted_amount: 5 })
    const b = makeExpense({ id: "b", split_group_id: "g1", category_id: "cat-2", converted_amount: 25 })
    const group: SplitGroup = { splitGroupId: "g1", siblings: [a, b] }
    const flags = new Map([["cat-1", false], ["cat-2", false]])
    const { primary, overflow } = partitionSplitSiblings(group, flags)
    expect(primary.id).toBe("b")
    expect(overflow.id).toBe("a")
  })

  it("tells the halves apart by the one known category when the other was deactivated", () => {
    const small = makeExpense({ id: "small", category_id: "cat-1", converted_amount: 5 })
    const large = makeExpense({ id: "large", category_id: "cat-2", converted_amount: 25 })
    const primaryId = (flags: [string, boolean][], siblings: SplitGroup["siblings"]) =>
      partitionSplitSiblings({ siblings }, new Map(flags)).primary.id
    for (const siblings of [[small, large], [large, small]] as SplitGroup["siblings"][]) {
      expect(primaryId([["cat-1", false]], siblings)).toBe("small")
      expect(primaryId([["cat-1", true]], siblings)).toBe("large")
      expect(primaryId([["cat-2", false]], siblings)).toBe("large")
      expect(primaryId([["cat-2", true]], siblings)).toBe("small")
      expect(primaryId([], siblings)).toBe("large")
    }
  })
})
