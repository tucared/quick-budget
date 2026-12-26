import { describe, it, expect } from "vitest"
import { planEntryWrites, planSync, type LedgerRow, type PlannedEntry, type SyncPlan } from "./sync-plan"
import type { MemberMap, ReconcileEntry } from "./mapping"
import type { FetchedRegistry, TricountMembership } from "./types"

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
const outsidersOnly = entry({ membership_owned: membership(2), allocations: [alloc(2, "-20.00")] })

const NOBODY: MemberMap = { "1": null, "2": null }
const ANA: MemberMap = { "1": "u1", "2": null }

const row = (tricount_entry_id: number, overrides: Partial<LedgerRow> = {}): LedgerRow => ({
  id: `row-${tricount_entry_id}`,
  tricount_entry_id,
  expense_id: `expense-${tricount_entry_id}`,
  content_hash: "an older hash",
  ...overrides,
})

const planFor = (registry: Partial<FetchedRegistry>, memberMap: MemberMap, ledger: LedgerRow[]) =>
  planSync({
    registry: {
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
    users: [{ id: "u1", full_name: "Ana", email: "user1@example.com" }],
    timeZone: "Europe/Paris",
    ledger,
  })

describe("planSync", () => {
  const plan = (entries: Entry[], ledger: LedgerRow[] = [], memberMap: MemberMap = ANA): SyncPlan => {
    const result = planFor({ entries }, memberMap, ledger)
    if ("refusal" in result) throw new Error(result.refusal)
    return result
  }
  const written = (p: SyncPlan) => p.toWrite.map((w) => w.entry.tricountEntryId)

  it("writes new and changed entries, in Tricount's order, and leaves unchanged ones", () => {
    const entries = [entry({ id: 3 }), entry({ id: 1 }), entry({ id: 2 })]
    const unchanged = row(1, { content_hash: plan(entries).toWrite[1].hash })
    const changed = row(2)

    const result = plan(entries, [unchanged, changed])
    expect(written(result)).toEqual([3, 2])
    expect(result.toWrite.map((w) => w.ledgerRow)).toEqual([null, changed])
    expect(result.unchanged).toBe(1)
    expect(result.toRemove).toEqual([])
  })

  it("still recognises what earlier versions synced", () => {
    // A stored hash. If this fails, the next sync rewrites every synced expense.
    expect(plan([entry()], [row(999, { content_hash: "be5f87d2" })])).toMatchObject({ toWrite: [], unchanged: 1 })
  })

  it.each<[string, Partial<Entry>]>([
    ["amount", { amount: { currency: "EUR", value: "-21.00" } }],
    ["currency", { amount: { currency: "BRL", value: "-20.00" } }],
    ["share", { allocations: [alloc(1, "-5.00"), alloc(2, "-15.00")] }],
    ["payer", { membership_owned: membership(2) }],
    ["date", { date: "2026-06-08 13:33:31.295000" }],
    ["description", { description: "Other" }],
  ])("writes an entry again when its %s changed", (_, change) => {
    const ledger = [row(999, { content_hash: plan([entry()]).toWrite[0].hash })]
    expect(written(plan([entry(change)], ledger))).toEqual([999])
  })

  it.each<[string, Entry[]]>([
    ["not listed any more", []],
    ["deleted", [entry({ id: 1, status: "DELETED" })]],
    ["now a settlement", [entry({ id: 1, type_transaction: "BALANCE" })]],
    ["not the household's any more", [{ ...outsidersOnly, id: 1 }]],
  ])("removes an entry that is %s", (_, entries) => {
    const result = plan([entry(), ...entries], [row(1)])
    expect(result.toRemove).toEqual([{ table: "expenses", id: "expense-1" }])
    expect(written(result)).toEqual([999])
  })

  it("removes the expense when there is one, which takes its ledger row along, else the ledger row", () => {
    expect(plan([entry()], [row(2, { expense_id: null }), row(1)]).toRemove).toEqual([
      { table: "tricount_entry_map", id: "row-2" },
      { table: "expenses", id: "expense-1" },
    ])
  })

  it("removes everything once the mapping excludes everyone", () => {
    expect(plan([entry()], [row(999), row(1)], NOBODY)).toMatchObject({
      toWrite: [],
      toRemove: [{ id: "expense-999" }, { id: "expense-1" }],
    })
  })

  it("doesn't count anyone whose saved user is not in the household", () => {
    expect(plan([entry()], [], { "1": "left-the-household" }).toWrite).toEqual([])
  })

  it("names the participants nobody decided on yet", () => {
    expect(plan([entry()], [], { "1": "u1" }).unmatchedMembers).toEqual(["Friend"])
    expect(plan([entry()], [], ANA).unmatchedMembers).toEqual([])
  })

  it("has nothing to do or refuse for an empty tricount that was never synced", () => {
    expect(plan([])).toEqual({ toWrite: [], toRemove: [], unchanged: 0, unmatchedMembers: [] })
  })
})

describe("planSync with nothing left to mirror", () => {
  // The refusal, or null when all entries may be removed.
  const refusal = (memberMap: MemberMap, registry: Partial<FetchedRegistry> = {}, count = 5) => {
    const ledger = Array.from({ length: count }, (_, i) => row(i + 1))
    const result = planFor(registry, memberMap, ledger)
    if ("refusal" in result) return result.refusal
    expect(result.toWrite).toEqual([])
    expect(result.toRemove).toHaveLength(count)
    return null
  }

  it.each<[string, MemberMap]>([
    ["everyone excluded", NOBODY],
    ["everyone unset", {}],
    ["some excluded, the others unset", { "1": null }],
  ])("removes all when the saved mapping maps nobody: %s", (_, memberMap) => {
    expect(refusal(memberMap)).toBeNull()
  })

  const NO_REMAP = "If not, try again later."
  const REMAP = "If not, check the member mapping or try again later."

  it.each<[string, Partial<FetchedRegistry>]>([
    ["no entries", { entries: [] }],
    ["unknown entry type", { entries: [entry({ type_transaction: "EXPENSE" })] }],
    ["unknown entry status", { entries: [entry({ status: "OPEN" })] }],
    ["unreadable date", { entries: [entry({ date: "07/06/2026" })] }],
    ["no payer and no allocations", { entries: [entry({ membership_owned: undefined, allocations: [] })] }],
    ["no participants", { members: [] }],
    ["participants with other ids", { members: [{ id: 71, name: "Ana" }] }],
  ])("refuses when nothing could be read, whoever is mapped: %s", (_, registry) => {
    expect(refusal(NOBODY, registry)).toContain(NO_REMAP)
    expect(refusal(ANA, registry)).toContain("nothing that could be synced")
  })

  it.each<[string, Entry[]]>([
    ["no entry involves them", [outsidersOnly]],
    ["their only entry was deleted", [outsidersOnly, entry({ id: 1, status: "DELETED" })]],
    ["their only entry is a settlement", [outsidersOnly, entry({ id: 1, type_transaction: "BALANCE" })]],
  ])("refuses when a participant is mapped but %s", (_, entries) => {
    expect(refusal(ANA, { entries })).toContain(REMAP)
  })

  it("refuses when the mapped participant is no longer listed, without suggesting the mapping", () => {
    // The mapping editor only lists current participants.
    expect(refusal({ "71": "u1", "72": null })).toContain(NO_REMAP)
    expect(refusal(ANA, { members: [{ id: 2, name: "Friend" }] })).toContain(NO_REMAP)
  })

  it("refuses when the mapping points at a member who left the household", () => {
    // resolveMembers calls this participant excluded, but nobody chose that.
    expect(refusal({ "1": "left-the-household", "2": null })).toContain(REMAP)
  })

  it("names the tricount and counts the synced entries", () => {
    expect(refusal(ANA, { entries: [outsidersOnly] }, 1)).toBe(
      'Tricount returned nothing that could be synced for your household in "Trip", ' +
        "so its 1 synced entry was kept. If that is right, use Unlink & delete. " +
        "If not, check the member mapping or try again later."
    )
    expect(refusal(NOBODY, { entries: [] }, 5)).toBe(
      'Tricount returned nothing that could be synced for your household in "Trip", ' +
        "so its 5 synced entries were kept. If that is right, use Unlink & delete. If not, try again later."
    )
  })
})

describe("planEntryWrites", () => {
  const planned = (entry: Partial<ReconcileEntry> = {}, ledgerRow: LedgerRow | null = null): PlannedEntry => ({
    entry: {
      tricountEntryId: 1,
      shareCents: 617,
      paidCents: 1234,
      currency: "EUR",
      entryDate: "2026-06-07",
      description: "Test Expense",
      ...entry,
    },
    hash: "hash",
    ledgerRow,
  })
  const writes = (p: PlannedEntry, rate = 1, baseCurrency = "EUR") =>
    planEntryWrites(p, rate, { categoryId: "cat-1", baseCurrency })
  // The columns of the expense a new entry gets, or null without one.
  const expense = (entry: Partial<ReconcileEntry>, rate = 1, baseCurrency = "EUR") => {
    const write = writes(planned(entry), rate, baseCurrency).expense
    return write && "fields" in write ? write.fields : write
  }

  const PAID = {}
  const OUTSIDER_PAID = { paidCents: 0 }
  // 0.02 BRL × 0.164 = 0.00328: whether an expense is needed also depends on the rate.
  const ROUNDS_TO_ZERO = { paidCents: 2, currency: "BRL" }
  const withExpense = row(1)
  const without = row(1, { expense_id: null })
  const INSERT = { action: "insert" }
  const UPDATE_ROW = { action: "update", id: "row-1" }
  const DELETE_EXPENSE = { action: "delete", id: "expense-1" }

  it.each<[string, Partial<ReconcileEntry>, LedgerRow | null, object | null, object]>([
    ["new, needs an expense", PAID, null, INSERT, INSERT],
    ["new, needs none", OUTSIDER_PAID, null, null, INSERT],
    ["new, rounds to 0", ROUNDS_TO_ZERO, null, null, INSERT],
    ["had an expense, still needs it", PAID, withExpense, { action: "update", id: "expense-1" }, UPDATE_ROW],
    ["had none, needs one", PAID, without, INSERT, UPDATE_ROW],
    ["had none, needs none", OUTSIDER_PAID, without, null, UPDATE_ROW],
    // Deleting the expense cascades the ledger row away.
    ["had an expense, needs none", OUTSIDER_PAID, withExpense, DELETE_EXPENSE, INSERT],
    ["had an expense, now rounds to 0", ROUNDS_TO_ZERO, withExpense, DELETE_EXPENSE, INSERT],
  ])("%s", (_, entry, ledgerRow, expenseWrite, rowWrite) => {
    const result = writes(planned(entry, ledgerRow), 0.164)
    if (expenseWrite) expect(result.expense).toMatchObject(expenseWrite)
    else expect(result.expense).toBeNull()
    expect(result.ledgerRow).toMatchObject(rowWrite)
  })

  it("keeps the signed paid and share amounts in the base currency on the ledger row", () => {
    expect(writes(planned({ paidCents: 1000, shareCents: 333, currency: "BRL" }), 0.164).ledgerRow.fields).toEqual({
      entry_date: "2026-06-07",
      paid_converted_amount: 1.64,
      share_converted_amount: 0.55,
      content_hash: "hash",
    })
    // Income is negative, and an outsider's payment counts for the share only.
    expect(writes(planned({ paidCents: -50000, shareCents: -33333 })).ledgerRow.fields).toMatchObject({
      paid_converted_amount: -500,
      share_converted_amount: -333.33,
    })
    expect(writes(planned(OUTSIDER_PAID)).ledgerRow.fields).toMatchObject({
      paid_converted_amount: 0,
      share_converted_amount: 6.17,
    })
  })

  it("builds the expense columns at rate 1 (EUR base)", () => {
    expect(expense(PAID)).toEqual({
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
    expect(expense({ paidCents: 1000, currency: "BRL" }, 0.164)).toMatchObject({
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
    expect(expense({ paidCents: 10000, currency: "BRL" }, 0.15, "GBP")).toMatchObject({
      amount: 100,
      currency: "BRL",
      converted_amount: 15,
      converted_currency: "GBP",
      exchange_rate: 0.15,
    })
  })

  it("stores a base-currency entry at rate 1 with the base as converted_currency", () => {
    expect(expense({ paidCents: 5000, currency: "GBP" }, 1, "GBP")).toMatchObject({
      amount: 50,
      currency: "GBP",
      converted_amount: 50,
      converted_currency: "GBP",
      exchange_rate: 1,
    })
  })

  it("has no expense when the converted amount rounds to 0, which the DB CHECK would reject", () => {
    expect(expense({ paidCents: 2, currency: "BRL" }, 0.164)).toBeNull()
    // 0.03 BRL × 0.164 = 0.00492 → still 0.00.
    expect(expense({ paidCents: 3, currency: "BRL" }, 0.164)).toBeNull()
  })

  it("keeps the smallest amount that rounds to a whole cent", () => {
    // 0.04 BRL × 0.164 = 0.00656 → rounds to 0.01.
    expect(expense({ paidCents: 4, currency: "BRL" }, 0.164)).toMatchObject({ amount: 0.04, converted_amount: 0.01 })
    // 1 cent of EUR at rate 1 stays a valid expense.
    expect(expense({ paidCents: 1 })).toMatchObject({ amount: 0.01, converted_amount: 0.01 })
  })

  it("mirrors what the household paid, not its share", () => {
    // Paid 100 for a dinner, own share 50.
    expect(expense({ paidCents: 10000, shareCents: 5000 })).toMatchObject({ amount: 100 })
    expect(expense({ paidCents: 0, shareCents: 5000 })).toBeNull()
    // Received money.
    expect(expense({ paidCents: -50000, shareCents: -33333 })).toBeNull()
  })
})
