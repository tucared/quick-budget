import { beforeEach, describe, it, expect, vi } from "vitest"
import type { Database } from "@/lib/database.types"
import { fetchExchangeRate } from "@/lib/exchange-rate-api"
import { fetchRegistry } from "./client"
import { FakeSupabase, type Call } from "./fake-supabase"
import { publicSyncErrorMessage, runSync, NothingToSyncError } from "./sync"
import type { FetchedRegistry, TricountMembership } from "./types"

vi.mock("./client", () => ({ fetchRegistry: vi.fn() }))
vi.mock("@/lib/exchange-rate-api", () => ({ fetchExchangeRate: vi.fn() }))

describe("runSync", () => {
  type Entry = FetchedRegistry["entries"][number]
  type Link = Database["public"]["Tables"]["tricount_links"]["Row"]

  const membership = (id: number) => ({ RegistryMembershipNonUser: { id } }) as TricountMembership
  // Participant 1 is Ana, of the household; 2 is a friend. They share every entry.
  const entry = (id: number, { payer = 1, total = 20, currency = "EUR" } = {}): Entry => ({
    id,
    uuid: "e",
    status: "ACTIVE",
    amount: { currency, value: `-${total}.00` },
    description: `Entry ${id}`,
    type: "MANUAL",
    type_transaction: "NORMAL",
    membership_owned: membership(payer),
    allocations: [1, 2].map((m) => ({ amount: { currency, value: `-${total / 2}.00` }, membership: membership(m) })),
    date: "2026-06-07 13:33:31.295000",
  })
  const link = {
    id: "link",
    default_category_id: "tricount",
    member_map: { "1": "ana", "2": null },
    timezone: "Europe/Paris",
  } as Partial<Link> as Link

  let db: FakeSupabase
  beforeEach(() => {
    db = new FakeSupabase()
    db.tables.users = [{ id: "ana", household_id: "home" }]
    db.tables.tricount_links = [{ id: "link", title: null, last_synced_at: null }]
    vi.mocked(fetchExchangeRate).mockReset().mockResolvedValue(0.5)
  })

  const sync = (entries: Entry[]) => {
    vi.mocked(fetchRegistry).mockResolvedValueOnce({
      title: "Trip",
      currency: "EUR",
      members: [{ id: 1, name: "Ana" }, { id: 2, name: "Friend" }],
      entries,
    })
    return runSync(db.client, { householdId: "home", baseCurrency: "EUR", link })
  }
  /** Each entry in the ledger, with what the household paid. */
  const ledger = () => db.tables.tricount_entry_map.map((row) => [row.tricount_entry_id, row.paid_converted_amount])
  const isRemoval = ({ action }: Call) => action === "delete"

  it("saves every entry, then has nothing to do", async () => {
    const entries = [entry(1), entry(2, { payer: 2 })]
    expect(await sync(entries)).toEqual({
      title: "Trip", created: 2, updated: 0, deleted: 0, skipped: 0, skippedForRate: 0, unmatchedMembers: [],
    })
    expect(ledger()).toEqual([[1, 20], [2, 0]])
    expect(db.tables.tricount_links[0]).toMatchObject({ title: "Trip", last_synced_at: expect.any(String) })

    expect(await sync(entries)).toMatchObject({ created: 0, updated: 0, deleted: 0, skipped: 2 })
  })

  it("saves new and changed entries first, removes last, and then updates the link", async () => {
    await sync([entry(1), entry(2), entry(3, { payer: 2 })])
    const writes: string[] = []
    db.before = ({ action }) => void (action !== "select" && writes.push(action))

    expect(await sync([entry(2, { total: 30 }), entry(4)])).toMatchObject({ created: 1, updated: 1, deleted: 2 })
    expect(ledger()).toEqual([[2, 30], [4, 20]])
    expect(writes).toEqual(["rpc", "rpc", "delete", "delete", "update"])
  })

  it("keeps the ledger row of a removed entry when an overlapping sync just gave it an expense", async () => {
    await sync([entry(1), entry(2, { payer: 2 })])
    db.before = (call) => {
      if (isRemoval(call)) db.tables.tricount_entry_map[1].expense_id = "theirs"
    }
    await sync([entry(1)])
    expect(ledger()).toEqual([[1, 20], [2, 0]])

    db.before = () => {}
    await sync([entry(1)])
    expect(ledger()).toEqual([[1, 20]])
  })

  it("leaves an entry without a rate alone, and counts it", async () => {
    await sync([entry(1, { currency: "USD" })])
    expect(ledger()).toEqual([[1, 10]])
    db.tables.exchange_rates = []
    vi.mocked(fetchExchangeRate).mockRejectedValue(new Error("Frankfurter is down"))

    const entries = [entry(1, { currency: "USD", total: 30 }), entry(2, { currency: "USD" }), entry(3)]
    expect(await sync(entries)).toMatchObject({ created: 1, updated: 0, deleted: 0, skippedForRate: 2 })
    expect(ledger()).toEqual([[1, 10], [3, 20]])
  })

  it("stops at an entry that can't be saved, and does the rest in the next sync", async () => {
    await sync([entry(1), entry(2)])
    const entries = [entry(2, { total: 30 }), entry(3), entry(4)]
    db.before = ({ values }) => values.p_tricount_entry_id === 3
    await expect(sync(entries)).rejects.toThrow("Failed to save entry: connection lost")
    expect(ledger()).toEqual([[1, 20], [2, 30]])

    db.before = () => {}
    expect(await sync(entries)).toMatchObject({ created: 2, updated: 0, deleted: 1, skipped: 1 })
    expect(ledger()).toEqual([[2, 30], [3, 20], [4, 20]])
  })

  it("fails when an entry can't be removed, and removes it in the next sync", async () => {
    await sync([entry(1), entry(2)])
    db.before = isRemoval
    await expect(sync([entry(2)])).rejects.toThrow("Failed to delete expense: connection lost")

    db.before = () => {}
    expect(await sync([entry(2)])).toMatchObject({ deleted: 1 })
    expect(ledger()).toEqual([[2, 20]])
  })

  it("fails when the link can't be updated at the end, and keeps the entries", async () => {
    db.before = ({ on }) => on === "tricount_links"
    await expect(sync([entry(1)])).rejects.toThrow("Failed to update tricount link: connection lost")

    db.before = () => {}
    expect(await sync([entry(1)])).toMatchObject({ created: 0, skipped: 1 })
  })

  describe("with a ledger longer than one answer of the API", () => {
    const entries = Array.from({ length: 2001 }, (_, i) => entry(i + 1))
    beforeEach(async () => void (await sync(entries)))

    it("knows every entry in it", async () => {
      expect(await sync(entries)).toMatchObject({ created: 0, updated: 0, deleted: 0, skipped: 2001 })
    })

    it("changes nothing when a next part of the ledger can't be read", async () => {
      db.before = ({ after }) => after !== undefined
      await expect(sync([entry(1)])).rejects.toThrow("Failed to load sync map: connection lost")
      expect(ledger()).toHaveLength(2001)
    })
  })
})

describe("publicSyncErrorMessage", () => {
  it("passes a message written for the person through verbatim", () => {
    const message = "Tricount returned nothing that could be synced."
    expect(publicSyncErrorMessage(new NothingToSyncError(message))).toBe(message)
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
