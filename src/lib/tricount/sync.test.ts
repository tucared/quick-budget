import { describe, it, expect } from "vitest"
import {
  expenseFields,
  publicSyncErrorMessage,
  refuseRemovingAll,
  EmptyRegistryError,
} from "./sync"
import type { MemberMap, ReconcileEntry } from "./mapping"
import type { FetchedRegistry, TricountMembership } from "./types"

function paid(overrides: Partial<ReconcileEntry> = {}): ReconcileEntry {
  return {
    tricountEntryId: 1,
    shareCents: 617,
    paidCents: 1234,
    currency: "EUR",
    entryDate: "2026-06-07",
    description: "Test Expense",
    ...overrides,
  }
}

describe("expenseFields", () => {
  it("builds the expense columns at rate 1 (EUR base)", () => {
    expect(expenseFields(paid(), 1, "cat-1", "EUR")).toEqual({
      amount: 12.34,
      currency: "EUR",
      converted_amount: 12.34,
      converted_currency: "EUR",
      exchange_rate: 1,
      expense_date: "2026-06-07",
      description: "Test Expense",
      category_id: "cat-1",
      is_cash: false,
    })
  })

  it("converts a foreign-currency amount at the resolved rate", () => {
    const fields = expenseFields(paid({ paidCents: 1000, currency: "BRL" }), 0.164, "cat-1", "EUR")
    expect(fields).toMatchObject({
      amount: 10,
      currency: "BRL",
      converted_amount: 1.64,
      converted_currency: "EUR",
      exchange_rate: 0.164,
      category_id: "cat-1",
    })
  })

  it("denominates converted_amount in a non-EUR base currency (GBP base)", () => {
    // 100 BRL at a BRL→GBP cross-rate of 0.15 converts to 15 GBP and
    // tags the row's converted_currency as GBP.
    const fields = expenseFields(paid({ paidCents: 10000, currency: "BRL" }), 0.15, "cat-1", "GBP")
    expect(fields).toMatchObject({
      amount: 100,
      currency: "BRL",
      converted_amount: 15,
      converted_currency: "GBP",
      exchange_rate: 0.15,
    })
  })

  it("stores a base-currency entry at rate 1 with the base as converted_currency", () => {
    // A GBP entry for a GBP household: rate 1, converted_currency GBP.
    const fields = expenseFields(paid({ paidCents: 5000, currency: "GBP" }), 1, "cat-1", "GBP")
    expect(fields).toMatchObject({
      amount: 50,
      currency: "GBP",
      converted_amount: 50,
      converted_currency: "GBP",
      exchange_rate: 1,
    })
  })

  it("returns null when the converted base-currency amount rounds to 0 (sub-cent amount)", () => {
    // 0.02 BRL × 0.164 = 0.00328 → rounds to 0.00, which the DB CHECK
    // converted_amount <> 0 would reject.
    expect(expenseFields(paid({ paidCents: 2, currency: "BRL" }), 0.164, "cat-1", "EUR")).toBeNull()
    // 0.03 BRL × 0.164 = 0.00492 → still 0.00.
    expect(expenseFields(paid({ paidCents: 3, currency: "BRL" }), 0.164, "cat-1", "EUR")).toBeNull()
  })

  it("keeps the smallest amount that rounds to a whole cent", () => {
    // 0.04 BRL × 0.164 = 0.00656 → rounds to 0.01.
    expect(
      expenseFields(paid({ paidCents: 4, currency: "BRL" }), 0.164, "cat-1", "EUR")
    ).toMatchObject({ amount: 0.04, converted_amount: 0.01 })
    // 1 cent of EUR at rate 1 stays a valid expense.
    expect(expenseFields(paid({ paidCents: 1 }), 1, "cat-1", "EUR")).toMatchObject({
      amount: 0.01,
      converted_amount: 0.01,
    })
  })
})

describe("expenseFields mirrors cash, not the household share", () => {
  it("counts the full amount when the household paid", () => {
    // Paid 100 for a dinner, own share 50.
    expect(expenseFields(paid({ paidCents: 10000, shareCents: 5000 }), 1, "cat-1", "EUR")).toMatchObject({ amount: 100 })
  })

  it("mirrors nothing when an outsider paid", () => {
    expect(expenseFields(paid({ paidCents: 0, shareCents: 5000 }), 1, "cat-1", "EUR")).toBeNull()
  })

  it("mirrors nothing when the household received money", () => {
    expect(expenseFields(paid({ paidCents: -50000, shareCents: -33333 }), 1, "cat-1", "EUR")).toBeNull()
  })
})

describe("refuseRemovingAll", () => {
  type Entry = FetchedRegistry["entries"][number]

  const membership = (id: number): TricountMembership => ({
    RegistryMembershipNonUser: {
      id,
      uuid: "x",
      alias: { pointer: { type: "UUID", value: "x", name: "n" } },
    },
  })
  const alloc = (id: number, value: string) => ({
    amount: { currency: "EUR", value },
    membership: membership(id),
  })

  // Participant 1 paid 20, shared with participant 2.
  const entry = (overrides: Partial<Entry> = {}): Entry => ({
    id: 999,
    uuid: "e",
    status: "ACTIVE",
    amount: { currency: "EUR", value: "-20.00" },
    description: "Test Expense",
    type: "MANUAL",
    type_transaction: "NORMAL",
    membership_owned: membership(1),
    allocations: [alloc(1, "-10.00"), alloc(2, "-10.00")],
    date: "2026-06-07 13:33:31.295000",
    ...overrides,
  })

  const refusal = (memberMap: MemberMap, registry: Partial<FetchedRegistry> = {}, count = 5) =>
    refuseRemovingAll(
      {
        title: "Trip",
        currency: "EUR",
        members: [
          { id: 1, name: "Ana" },
          { id: 2, name: "Friend" },
        ],
        entries: [entry()],
        ...registry,
      },
      memberMap,
      "Europe/Paris",
      count
    )

  const NOBODY: MemberMap = { "1": null, "2": null }
  const ANA: MemberMap = { "1": "u1", "2": null }

  it.each<[string, MemberMap]>([
    ["everyone excluded", NOBODY],
    ["everyone unset", {}],
    ["some excluded, the others unset", { "1": null }],
  ])("allows it when the saved mapping maps nobody: %s", (_, memberMap) => {
    expect(refusal(memberMap)).toBeNull()
  })

  it("refuses when no entries came back, whoever is mapped", () => {
    expect(refusal(NOBODY, { entries: [] })).toContain("returned no entries")
    expect(refusal(ANA, { entries: [] })).toContain("returned no entries")
  })

  it.each<[string, Partial<FetchedRegistry>]>([
    ["unknown entry type", { entries: [entry({ type_transaction: "EXPENSE" })] }],
    ["unknown entry status", { entries: [entry({ status: "OPEN" })] }],
    ["unreadable date", { entries: [entry({ date: "07/06/2026" })] }],
    ["no payer and no allocations", { entries: [entry({ membership_owned: undefined, allocations: [] })] }],
    ["empty member list", { members: [] }],
    ["member list with other ids", { members: [{ id: 71, name: "Ana" }] }],
  ])("refuses when nothing could be read, whoever is mapped: %s", (_, registry) => {
    expect(refusal(NOBODY, registry)).toContain("could be read")
    expect(refusal(ANA, registry)).toContain("could be read")
  })

  it("refuses when someone is mapped but no entry involves them", () => {
    const entries = [entry({ membership_owned: membership(2), allocations: [alloc(2, "-20.00")] })]
    expect(refusal(ANA, { entries })).toContain("mapped to a household member")
  })

  it("refuses when the mapped id is gone from a registry that still reads fine", () => {
    expect(refusal({ "71": "u1", "72": null })).toContain("mapped to a household member")
  })

  it("refuses when the mapping points at a user who left the household", () => {
    // resolveMembers calls this participant excluded, but nobody chose that.
    expect(refusal({ "1": "left-the-household", "2": null })).toContain("mapped to a household member")
  })

  it("names the tricount and counts the entries at stake", () => {
    expect(refusal(ANA, { entries: [] }, 1)).toContain('"Trip" returned no entries while 1 synced entry exists')
    expect(refusal(ANA, { entries: [] }, 5)).toContain("while 5 synced entries exist")
  })
})

describe("publicSyncErrorMessage", () => {
  it("passes the shape-drift abort message through verbatim", () => {
    const message = '"Trip" returned no entries while 5 synced entries exist — sync aborted.'
    expect(publicSyncErrorMessage(new EmptyRegistryError(message))).toBe(message)
  })

  it("launders internal errors instead of leaking raw detail", () => {
    const raw = 'Failed to insert expense: violates check constraint "expenses_converted_amount_check"'
    const message = publicSyncErrorMessage(new Error(raw))
    expect(message).not.toContain("check constraint")
    expect(message).not.toContain(raw)
  })

  it("launders non-Error values", () => {
    expect(typeof publicSyncErrorMessage("boom")).toBe("string")
    expect(publicSyncErrorMessage(undefined)).not.toContain("undefined")
  })
})
