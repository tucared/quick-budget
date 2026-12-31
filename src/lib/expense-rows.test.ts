import { describe, it, expect } from "vitest"
import { nextExpenseRows, PAGE_SIZE, reloadSize, resumeExpenseRows, startExpenseRows, type ExpenseRows, type ExpenseRowsEvent } from "./expense-rows"
import type { ExpenseWithDetails } from "./types"

// Day 1 is the oldest. An expense is created on its day, unless told otherwise.
const time = (day: number, hour = 10) => new Date(Date.UTC(2026, 0, day, hour)).toISOString()

function expense(id: string, day: number, more: Partial<ExpenseWithDetails> = {}): ExpenseWithDetails {
  const created_at = more.created_at ?? time(day)
  return {
    id,
    logged_by_user_id: "user-1",
    household_id: "hh-1",
    category_id: "cat-1",
    is_cash: false,
    amount: 10,
    currency: "EUR",
    converted_amount: 10,
    converted_currency: "EUR",
    exchange_rate: 1,
    expense_date: time(day).slice(0, 10),
    description: null,
    split_group_id: null,
    created_at,
    updated_at: created_at,
    ...more,
  }
}

/** A full page: d100, d99 … d71 for page(100). */
const page = (newestDay: number) =>
  Array.from({ length: PAGE_SIZE }, (_, i) => expense(`d${newestDay - i}`, newestDay - i))

const LATER = time(200)
const replay = (start: ExpenseRows, ...events: ExpenseRowsEvent[]) => events.reduce(nextExpenseRows, start)
const changed = (...rows: ExpenseWithDetails[]): ExpenseRowsEvent => ({ type: "changed", rows })
const deleted = (...ids: string[]): ExpenseRowsEvent => ({ type: "deleted", ids })
const reloaded = (rows: ExpenseWithDetails[]): ExpenseRowsEvent => ({ type: "reloaded", rows })
const nextPage = (state: ExpenseRows, rows: ExpenseWithDetails[]): ExpenseRowsEvent => {
  if (!state.cursor) throw new Error("There is no next page")
  return { type: "page", after: state.cursor, rows }
}
const ids = (state: ExpenseRows) => state.rows.map((row) => row.id)

function everyOrder<T>(items: T[]): T[][] {
  if (items.length < 2) return [items]
  return items.flatMap((item, i) => everyOrder(items.toSpliced(i, 1)).map((rest) => [item, ...rest]))
}

describe("order", () => {
  it("puts a back-dated expense under its own date, however late it was logged", () => {
    const list = startExpenseRows([expense("today", 9), expense("older", 7)])
    expect(ids(replay(list, changed(expense("backdated", 7, { created_at: LATER }))))).toEqual(["today", "backdated", "older"])
  })

  it("keeps the halves of a split together", () => {
    const halves = ["a", "b"].map((id) => expense(id, 8, { split_group_id: "g" }))
    expect(ids(replay(startExpenseRows([expense("x", 9), expense("y", 7)]), changed(...halves)))).toEqual(["x", "a", "b", "y"])
  })
})

describe("a list opened again", () => {
  const left = replay(startExpenseRows(page(100)), changed(expense("own", 101)))

  it("shows what was saved before leaving, until the reload", () => {
    expect(ids(resumeExpenseRows(left))).toEqual(ids(left))
    expect(resumeExpenseRows(left).cursor).toBe(left.cursor)
  })

  it("loses after the reload what was deleted meanwhile", () => {
    expect(ids(replay(resumeExpenseRows(left), reloaded(page(100))))).not.toContain("own")
  })
})

describe("paging", () => {
  const list = startExpenseRows(page(100))

  it("goes on from the last row the server gave, also after newer and older expenses came in", () => {
    const now = replay(list, changed(expense("new", 101)), changed(expense("old", 5)), deleted("d71"))
    expect(now.cursor).toMatchObject({ id: "d71" })
  })

  it("ends with a page that isn't full", () => {
    expect(startExpenseRows([expense("only", 1)]).cursor).toBeNull()
    expect(replay(list, nextPage(list, [expense("last", 5)])).cursor).toBeNull()
    expect(replay(list, nextPage(list, [])).cursor).toBeNull()
  })

  it("shows a row once when two pages have it, and both halves of a split cut in two", () => {
    const first = [...page(100).slice(0, -1), expense("half1", 71, { split_group_id: "g" })]
    const start = startExpenseRows(first)
    const now = replay(start, nextPage(start, [first[29], expense("half2", 71, { split_group_id: "g" }), expense("d70", 70)]))
    expect(ids(now).slice(-3)).toEqual(["half1", "half2", "d70"])
    expect(now.rows).toHaveLength(PAGE_SIZE + 2)
  })

  it("shows an expense older than what is loaded only with its page, and once", () => {
    const old = expense("d65", 65)
    const waiting = replay(list, changed(old))
    expect(ids(waiting)).not.toContain("d65")
    const now = replay(waiting, nextPage(waiting, page(70)))
    expect(ids(now)).toEqual([...page(100), ...page(70)].map((row) => row.id))
  })

  it("shows it when everything is loaded", () => {
    expect(ids(replay(list, changed(expense("old", 5)), nextPage(list, [expense("d70", 70)]))).slice(-2)).toEqual(["d70", "old"])
  })
})

describe("an expense moved to another date", () => {
  const list = startExpenseRows(page(100))

  it("appears when it moves up from a page that isn't loaded, and not again with that page", () => {
    const now = replay(list, changed(expense("d65", 101, { updated_at: LATER })))
    expect(ids(now)[0]).toBe("d65")
    // Asked for before the move.
    const after = replay(now, nextPage(now, page(70)))
    expect(ids(after)[0]).toBe("d65")
    expect(ids(after).filter((id) => id === "d65")).toHaveLength(1)
  })

  it.each([
    ["has it at its new place", [...page(70).slice(0, -1), expense("d90", 41, { updated_at: LATER })]],
    ["was asked for before the move, and doesn't have it", page(70)],
  ])("is found again after moving below the cursor, when the next page %s", (_, rows) => {
    const now = replay(list, changed(expense("d90", 41, { updated_at: LATER })))
    expect(ids(now)).not.toContain("d90")
    expect(ids(replay(now, nextPage(now, rows))).filter((id) => id === "d90")).toHaveLength(1)
  })
})

describe("events in any order", () => {
  const list = startExpenseRows(page(100))
  const version = (hour: number) => expense("e", 100, { amount: hour, updated_at: time(100, hour) })
  const amount = (state: ExpenseRows) => state.rows.find((row) => row.id === "e")?.amount

  it("ends with the newest version", () => {
    for (const order of everyOrder([11, 12, 13, 13])) {
      expect(amount(replay(list, ...order.map((hour) => changed(version(hour)))))).toBe(13)
    }
  })

  it("never brings a deleted expense back", () => {
    const events = [changed(version(11)), changed(version(12)), deleted("e"), nextPage(list, [version(11)])]
    for (const order of everyOrder(events)) expect(amount(replay(list, ...order))).toBeUndefined()
  })

  it("doesn't go back to the older version of a late page", () => {
    const events = [changed(expense("d70", 70, { amount: 99, updated_at: LATER })), nextPage(list, page(70))]
    for (const order of everyOrder(events)) {
      expect(replay(list, ...order).rows.find((row) => row.id === "d70")?.amount).toBe(99)
    }
  })
})

describe("reloading a list that may be old", () => {
  const old = startExpenseRows(page(100))
  const answer = [expense("while away", 101), ...page(100).filter((row) => row.id !== "d95")]

  it("adds what is new and removes what was deleted", () => {
    const now = replay(old, reloaded(answer))
    expect(ids(now)).toEqual(answer.map((row) => row.id))
    expect(now.cursor).toMatchObject({ id: "d71" })
  })

  it("keeps what happened during the reload", () => {
    const events = [
      changed(expense("mine", 102)),
      changed(expense("d90", 90, { amount: 99, updated_at: LATER })),
      deleted("d80"),
      reloaded(answer),
    ]
    for (const order of everyOrder(events)) {
      const now = replay(old, ...order)
      expect(ids(now).slice(0, 3)).toEqual(["mine", "while away", "d100"])
      expect(now.rows.find((row) => row.id === "d90")?.amount).toBe(99)
      expect(ids(now)).not.toContain("d80")
    }
  })

  it("loses what was heard before asking and is deleted since, but not what was heard after", () => {
    const asked = replay(old, changed(expense("gone", 101)))
    const now = replay(asked, changed(expense("mine", 102)), { type: "reloaded", rows: page(100), askedWith: asked })
    expect(ids(now)).toEqual(["mine", ...page(100).map((row) => row.id)])
  })

  it("keeps its length, and goes on after its last page", () => {
    expect(reloadSize(startExpenseRows([]))).toBe(PAGE_SIZE)
    expect(reloadSize(old)).toBe(PAGE_SIZE)
    const longer = replay(old, nextPage(old, page(70)))
    expect(reloadSize(longer)).toBe(2 * PAGE_SIZE)
    const now = replay(longer, reloaded([...page(100), ...page(70)]))
    expect(ids(now)).toEqual(ids(longer))
    expect(now.cursor).toMatchObject({ id: "d41" })
  })

  it("ignores a page of the old list, which could leave a gap", () => {
    const now = replay(old, reloaded(page(140)))
    expect(replay(now, nextPage(old, page(70)))).toBe(now)
    expect(ids(replay(now, nextPage(now, page(110))))).toEqual([...page(140), ...page(110)].map((row) => row.id))
  })
})

describe("synced expenses", () => {
  const synced = (more: Partial<ExpenseWithDetails> = {}) => expense("s", 100, more)
  const title = (state: ExpenseRows) => state.rows.find((row) => row.id === "s")?.syncedFrom

  it("stays read-only when a sync changes it", () => {
    const list = startExpenseRows([synced({ syncedFrom: "Lisbon" }), expense("manual", 99, { syncedFrom: null })])
    const now = replay(list, changed(synced({ amount: 99, updated_at: LATER })), changed(expense("manual", 99, { updated_at: LATER })))
    expect(now.rows).toMatchObject([
      { id: "s", amount: 99, syncedFrom: "Lisbon" },
      { id: "manual", syncedFrom: null },
    ])
  })

  it("is unsure about a broadcast one until the ledger's answer, whatever else arrives", () => {
    const list = startExpenseRows([])
    const broadcast = changed(synced())
    expect(title(replay(list, broadcast))).toBeUndefined()
    const events = [broadcast, changed(synced({ syncedFrom: "Lisbon" })), changed(synced({ amount: 99, updated_at: LATER }))]
    for (const order of everyOrder(events)) {
      expect(replay(list, ...order).rows).toMatchObject([{ id: "s", amount: 99, syncedFrom: "Lisbon" }])
    }
  })
})
