import { afterEach, beforeEach, describe, it, expect, vi } from "vitest"
import type { Database } from "@/lib/database.types"
import { fetchRegistry } from "./client"
import { FakeSupabase, type Call } from "./fake-supabase"
import { publicSyncErrorMessage, runSync, NothingToSyncError } from "./sync"
import type { FetchedRegistry, TricountMembership } from "./types"

vi.mock("./client", () => ({ fetchRegistry: vi.fn() }))

describe("runSync", () => {
  type Entry = FetchedRegistry["entries"][number]
  type Link = Database["public"]["Tables"]["tricount_links"]["Row"]

  const membership = (id: number) => ({ RegistryMembershipNonUser: { id } }) as TricountMembership
  // Participant 1 is Ana, of the household; 2 is a friend. They share every entry.
  const entry = (id: number, { payer = 1, total = 20, currency = "EUR", date = "2026-06-07" } = {}): Entry => ({
    id,
    uuid: "e",
    status: "ACTIVE",
    amount: { currency, value: `-${total}.00` },
    description: `Entry ${id}`,
    type: "MANUAL",
    type_transaction: "NORMAL",
    membership_owned: membership(payer),
    allocations: [1, 2].map((m) => ({ amount: { currency, value: `-${total / 2}.00` }, membership: membership(m) })),
    date: `${date} 13:33:31.295000`,
  })
  const link = {
    id: "link",
    default_category_id: "tricount",
    member_map: { "1": "ana", "2": null },
    timezone: "Europe/Paris",
  } as Partial<Link> as Link

  // Units per euro. Frankfurter answers with the last one published by now, up to the day asked for.
  const published: Record<string, Record<string, number>> = {
    "2026-06-04": { USD: 1.25, GBP: 1.6, IDR: 19709.66 },
    "2026-06-05": { USD: 2, GBP: 1.6, IDR: 19709.66, XAU: 0.0003 },
  }
  const frankfurter = vi.fn(async (url: string) => {
    const [, currency, day] = url.match(/v2\/rate\/EUR\/(.+)\?date=(.+)&providers=ECB/)!
    const date = Object.keys(published).findLast((d) => d <= day && Date.parse(`${d}T15:00Z`) <= Date.now())
    const rate = date && published[date][currency]
    return rate ? Response.json({ date, base: "EUR", quote: currency, rate }) : new Response(null, { status: 404 })
  })

  let db: FakeSupabase
  beforeEach(() => {
    db = new FakeSupabase()
    db.tables.users = [{ id: "ana", household_id: "home" }]
    db.tables.tricount_links = [{ id: "link", title: null, last_synced_at: null }]
    vi.stubGlobal("fetch", frankfurter.mockReset())
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-10T09:00:00Z") })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const sync = (entries: Entry[], baseCurrency = "EUR") => {
    vi.mocked(fetchRegistry).mockResolvedValueOnce({
      title: "Trip",
      currency: "EUR",
      members: [{ id: 1, name: "Ana" }, { id: 2, name: "Friend" }],
      entries,
    })
    return runSync(db.client, { householdId: "home", baseCurrency, link })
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
    frankfurter.mockRejectedValue(new Error("Frankfurter is down"))

    const entries = [entry(1, { currency: "USD", total: 30 }), entry(2, { currency: "USD" }), entry(3)]
    expect(await sync(entries)).toMatchObject({ created: 1, updated: 0, deleted: 0, skippedForRate: 2 })
    expect(ledger()).toEqual([[1, 10], [3, 20]])
  })

  describe("rates", () => {
    const stored = () => db.tables.exchange_rates?.map((row) => [row.currency, row.rate_date, row.rate_to_eur]) ?? []

    it("asks for each currency and day once, and stores a weekend's rate under Friday", async () => {
      const days = ["2026-06-05", "2026-06-06", "2026-06-07"]
      const entries = days.flatMap((date, i) => [
        entry(i, { currency: "USD", date }),
        entry(i + 10, { currency: "EUR", date }),
      ])
      expect(await sync(entries, "GBP")).toMatchObject({ created: 6, skippedForRate: 0 })
      expect(ledger()).toEqual([[0, 16], [10, 32], [1, 16], [11, 32], [2, 16], [12, 32]])
      expect(frankfurter).toHaveBeenCalledTimes(2)
      expect(stored()).toEqual([["USD", "2026-06-05", 0.5], ["GBP", "2026-06-05", 0.625]])
    })

    it("uses the last rate before today's publication, without storing it", async () => {
      const entries = [1, 2].map((id) => entry(id, { currency: "USD", date: "2026-06-05" }))
      vi.setSystemTime("2026-06-05T09:00:00Z")
      await sync(entries.slice(0, 1))
      expect(ledger()).toEqual([[1, 16]])
      expect(stored()).toEqual([])

      vi.setSystemTime("2026-06-05T15:00:00Z")
      await sync(entries)
      expect(ledger()).toEqual([[1, 16], [2, 10]])
      expect(stored()).toEqual([["USD", "2026-06-05", 0.5]])
    })

    it("converts with the 6 decimals that are stored, the first time too", async () => {
      const first = entry(1, { currency: "IDR", total: 10_000_000 })
      await sync([first], "GBP")
      await sync([first, entry(2, { currency: "IDR", total: 10_000_000 })], "GBP")
      expect(frankfurter).toHaveBeenCalledTimes(2)
      expect(ledger()).toEqual([[1, 820], [2, 820]])
    })

    it("skips an entry when its rate is 0 in 6 decimals", async () => {
      expect(await sync([entry(1, { currency: "IDR" })], "XAU")).toMatchObject({ created: 0, skippedForRate: 1 })
      expect(ledger()).toEqual([])
    })

    it("skips an entry when the base currency has no rate", async () => {
      expect(await sync([entry(1, { currency: "USD" })], "XYZ")).toMatchObject({ created: 0, skippedForRate: 1 })
      expect(stored()).toEqual([["USD", "2026-06-05", 0.5]])
    })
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
      await expect(sync([entry(1)])).rejects.toThrow("Failed to load sync ledger: connection lost")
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
    const raw = 'Failed to save entry: violates check constraint "expenses_converted_amount_check"'
    const message = publicSyncErrorMessage(new Error(raw))
    expect(message).not.toContain("check constraint")
    expect(message).not.toContain(raw)
  })

  it("launders non-Error values", () => {
    expect(typeof publicSyncErrorMessage("boom")).toBe("string")
    expect(publicSyncErrorMessage(undefined)).not.toContain("undefined")
  })
})
