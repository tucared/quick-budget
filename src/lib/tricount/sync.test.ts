import { describe, it, expect } from "vitest"
import { expenseFields, publicSyncErrorMessage, EmptyRegistryError } from "./sync"
import type { ReconcileEntry } from "./mapping"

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

  it("mirrors income as a negative amount", () => {
    expect(expenseFields(paid({ paidCents: -50000, shareCents: -33333 }), 1, "cat-1", "EUR")).toMatchObject({
      amount: -500,
      converted_amount: -500,
    })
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
