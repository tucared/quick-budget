// An in-memory stand-in for the Supabase client, for the tests of runSync: only
// what the sync calls, and what it can see of the answers. The rules of
// save_tricount_entry have their own tests, in supabase/tests/.

import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"

type Row = Record<string, unknown>
/** `on` is a table or a function. `after` is set when reading a next page. */
export type Call = { action: string; on: string; values: Row; after?: string }

/** The API's max_rows (supabase/config.toml): a longer answer is cut, without an error. */
const MAX_ROWS = 1000

export class FakeSupabase {
  tables: Record<string, Row[]> = { tricount_entry_map: [] }
  /** Runs before each call: return true to make it fail, or change the tables as another sync would. */
  before: (call: Call) => boolean | void = () => {}

  readonly client = {
    from: (table: string) => new Query(this, table),
    rpc: (name: string, values: Row) => new Query(this, name, "rpc", values),
  } as unknown as SupabaseClient<Database>

  run({ action, on, values }: Call, matches: (row: Row) => boolean): Row[] {
    const rows = (this.tables[on] ??= [])
    if (action === "select") return rows.filter(matches)
    if (action === "insert") rows.push(values)
    if (action === "update") rows.filter(matches).forEach((row) => Object.assign(row, values))
    if (action === "delete" && on === "tricount_entry_map") this.tables[on] = rows.filter((row) => !matches(row))
    // The expenses themselves aren't kept. Deleting one deletes its ledger row.
    if (action === "delete" && on === "expenses") {
      this.tables.tricount_entry_map = this.tables.tricount_entry_map.filter((row) => !matches({ id: row.expense_id }))
    }
    if (action === "rpc") this.saveEntry(values)
    return []
  }

  private saveEntry(values: Row) {
    const ledger = this.tables.tricount_entry_map
    const entryId = values.p_tricount_entry_id
    const saved = {
      link_id: values.p_link_id,
      tricount_entry_id: entryId,
      content_hash: values.p_content_hash,
      paid_converted_amount: values.p_paid_converted_amount,
      expense_id: Number(values.p_paid_converted_amount) > 0 ? `expense-${entryId}` : null,
    }
    const row = ledger.find((r) => r.tricount_entry_id === entryId)
    if (row) Object.assign(row, saved)
    else ledger.push({ id: crypto.randomUUID(), ...saved })
  }
}

/** Collects a call chain, and runs it when awaited. */
class Query {
  private filters: ((row: Row) => boolean)[] = []
  private orderBy?: string
  private single = false
  private after?: string

  constructor(private db: FakeSupabase, private on: string, private action = "select", private values: Row = {}) {}

  private set = (changes: object) => Object.assign(this, changes)
  private where = (filter: (row: Row) => boolean) => this.set({ filters: [...this.filters, filter] })
  select = () => this
  insert = (values: Row) => this.set({ action: "insert", values })
  update = (values: Row) => this.set({ action: "update", values })
  delete = () => this.set({ action: "delete" })
  eq = (column: string, value: unknown) => this.where((row) => row[column] === value)
  is = this.eq
  gt = (column: string, after: string) => this.set({ after }).where((row: Row) => String(row[column]) > after)
  order = (orderBy: string) => this.set({ orderBy })
  maybeSingle = () => this.set({ single: true })

  async then(resolve: (answer: unknown) => void) {
    const { action, on, values, after, orderBy } = this
    const call = { action, on, values, after }
    if (this.db.before(call)) return resolve({ data: null, count: null, error: { message: "connection lost" } })
    const found = this.db.run(call, (row) => this.filters.every((filter) => filter(row)))
    if (orderBy) found.sort((a, b) => (String(a[orderBy]) < String(b[orderBy]) ? -1 : 1))
    resolve({ data: this.single ? (found[0] ?? null) : found.slice(0, MAX_ROWS), count: found.length, error: null })
  }
}
