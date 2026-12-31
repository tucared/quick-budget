import type { ExpenseWithDetails } from "./types"

/** How many expenses are in a page, the first one included. A reload asks for several pages at once. */
export const PAGE_SIZE = 30

/**
 * The expense rows of /expenses. They come from pages, own saves and broadcasts,
 * in any order: an answer can be older than what a broadcast already said.
 *
 * So nothing is merged on arrival. Everything heard is kept, and `rows` is worked
 * out from it: of each expense the version with the newest `updated_at`, unless it
 * was deleted.
 */
export interface ExpenseRows {
  /**
   * What the list shows, newest first: everything down to the cursor, and nothing
   * older. An expense known to be older appears once its page is loaded: any
   * earlier, there would be a gap above it. Read-only are the rows with a
   * `syncedFrom`; where it is undefined, the ledger must still be asked.
   */
  rows: ExpenseWithDetails[]
  /** Where the next page starts: the last row the server gave. Null when there is none. */
  cursor: ExpenseWithDetails | null
  /** All that `rows` is worked out from. For this module only. */
  sources: { pages: ExpenseWithDetails[]; heard: ExpenseWithDetails[]; deletedIds: string[] }
}

export type ExpenseRowsEvent =
  /**
   * The first pages again, for a list that may be old: replaces the pages, and what
   * was heard before `askedWith`, the list as it was when they were asked for. That
   * may be deleted since. What was heard later stays: it can be newer than the answer.
   * Without `askedWith` it is not known what is older, so all that was heard stays.
   */
  | { type: "reloaded"; rows: ExpenseWithDetails[]; askedWith?: ExpenseRows }
  /** The page after a cursor. Ignored if the list was reloaded since it was asked for. */
  | { type: "page"; after: ExpenseWithDetails; rows: ExpenseWithDetails[] }
  /** New or edited, here or by the other member. */
  | { type: "changed"; rows: ExpenseWithDetails[] }
  /** For good: an id is never used again. */
  | { type: "deleted"; ids: string[] }

export function startExpenseRows(firstPage: ExpenseWithDetails[]): ExpenseRows {
  return withRows({ pages: firstPage, heard: [], deletedIds: [] }, cursorAfter(firstPage))
}

/** A list as it was left. A reload replaces it: what happened since was not heard. */
export function resumeExpenseRows({ rows, cursor }: ExpenseRows): ExpenseRows {
  return withRows({ pages: rows, heard: [], deletedIds: [] }, cursor)
}

export function nextExpenseRows(state: ExpenseRows, event: ExpenseRowsEvent): ExpenseRows {
  const { sources, cursor } = state
  switch (event.type) {
    case "reloaded": {
      const before = new Set(event.askedWith?.sources.heard)
      const heard = sources.heard.filter((row) => !before.has(row))
      return withRows({ ...sources, pages: event.rows, heard }, cursorAfter(event.rows))
    }
    case "page":
      if (event.after !== cursor) return state
      return withRows({ ...sources, pages: [...sources.pages, ...event.rows] }, cursorAfter(event.rows))
    case "changed":
      return withRows({ ...sources, heard: [...sources.heard, ...event.rows] }, cursor)
    case "deleted":
      return withRows({ ...sources, deletedIds: [...sources.deletedIds, ...event.ids] }, cursor)
  }
}

/**
 * How many to ask for to load a list again: whole pages, as many as it has. Only one
 * longer than MAX_RELOAD_PAGES gets shorter, and loads the rest again on scrolling.
 */
export const reloadSize = ({ rows }: ExpenseRows) =>
  Math.min(Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), MAX_RELOAD_PAGES) * PAGE_SIZE

// The API gives at most 1000 rows (max_rows in supabase/config.toml).
const MAX_RELOAD_PAGES = Math.floor(1000 / PAGE_SIZE)

// One page, or several from a reload. When they are full, there can be more.
const cursorAfter = (pages: ExpenseWithDetails[]) =>
  (pages.length % PAGE_SIZE === 0 && pages.at(-1)) || null

// The order the server pages in.
const newestFirst = (a: ExpenseWithDetails, b: ExpenseWithDetails) =>
  b.expense_date.localeCompare(a.expense_date) || Date.parse(b.created_at) - Date.parse(a.created_at)

function withRows(sources: ExpenseRows["sources"], cursor: ExpenseRows["cursor"]): ExpenseRows {
  const byId = new Map<string, ExpenseWithDetails>()
  for (const row of [...sources.pages, ...sources.heard]) {
    const known = byId.get(row.id)
    const newest = known && Date.parse(known.updated_at) > Date.parse(row.updated_at) ? known : row
    // It never changes, but not every version says it.
    const syncedFrom = row.syncedFrom === undefined ? known?.syncedFrom : row.syncedFrom
    byId.set(row.id, newest.syncedFrom === syncedFrom ? newest : { ...newest, syncedFrom })
  }
  for (const id of sources.deletedIds) byId.delete(id)
  const rows = [...byId.values()].filter((row) => !cursor || newestFirst(row, cursor) <= 0).sort(newestFirst)
  return { rows, cursor, sources }
}
