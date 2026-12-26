// What a sync has to change, decided without I/O: planSync compares Tricount
// with the ledger, planEntryWrites turns one planned entry and its rate into the
// rows to write. sync.ts looks up the rates and does the writes, in order.

import type { Database } from "@/lib/database.types"
import { round2 } from "@/lib/split-utils"
import {
  contentHash,
  mapReconcileEntry,
  resolveMembers,
  type HouseholdUser,
  type MemberMap,
  type ReconcileEntry,
} from "./mapping"
import type { FetchedRegistry } from "./types"

/** What the sync reads of a tricount_entry_map row. */
export type LedgerRow = Pick<
  Database["public"]["Tables"]["tricount_entry_map"]["Row"],
  "id" | "tricount_entry_id" | "expense_id" | "content_hash"
>

/** A new or changed entry. What to write for it depends on its rate: {@link planEntryWrites}. */
export interface PlannedEntry {
  entry: ReconcileEntry
  hash: string
  /** Null for a new entry. */
  ledgerRow: LedgerRow | null
}

export interface SyncPlan {
  /** In Tricount's order. The caller skips one without a confirmed rate: the next sync plans it again. */
  toWrite: PlannedEntry[]
  /** The row to delete for each entry that is gone. Deleting an expense cascades its ledger row. */
  toRemove: { table: "expenses" | "tricount_entry_map"; id: string }[]
  /** Entries whose ledger row already has their content hash: no rate and no write needed. */
  unchanged: number
  /** Participants still awaiting an explicit decision (not counted until mapped). */
  unmatchedMembers: string[]
}

/**
 * Compares a Tricount with the ledger. An entry is gone when it was deleted,
 * became a settlement, dropped to a zero household stake, or its participant
 * was un-mapped.
 *
 * With nothing left to mirror, that would remove every synced expense. It is
 * allowed only when the saved mapping maps nobody and Tricount's entries are still
 * readable; otherwise the answer is a refusal, as shown to the person.
 */
export function planSync({
  registry,
  memberMap,
  users,
  timeZone,
  ledger,
}: {
  registry: FetchedRegistry
  /** As saved on the link. */
  memberMap: MemberMap
  users: HouseholdUser[]
  timeZone: string
  ledger: LedgerRow[]
}): SyncPlan | { refusal: string } {
  const { resolved, householdMemberIds } = resolveMembers(registry.members, users, memberMap)
  const householdIdSet = new Set(householdMemberIds)

  const entries = new Map<number, ReconcileEntry>()
  for (const registryEntry of registry.entries) {
    const entry = mapReconcileEntry(registryEntry, householdIdSet, timeZone)
    if (entry) entries.set(entry.tricountEntryId, entry)
  }

  if (entries.size === 0 && ledger.length > 0) {
    const refusal = refuseRemovingAll(registry, memberMap, timeZone, ledger.length)
    if (refusal) return { refusal }
  }

  const ledgerByEntry = new Map(ledger.map((row) => [row.tricount_entry_id, row]))
  const toWrite: PlannedEntry[] = []
  for (const [entryId, entry] of entries) {
    const ledgerRow = ledgerByEntry.get(entryId) ?? null
    const hash = contentHash({
      shareCents: entry.shareCents,
      paidCents: entry.paidCents,
      currency: entry.currency,
      expenseDate: entry.entryDate,
      description: entry.description,
    })
    if (ledgerRow?.content_hash !== hash) toWrite.push({ entry, hash, ledgerRow })
  }

  return {
    toWrite,
    toRemove: ledger
      .filter((row) => !entries.has(row.tricount_entry_id))
      .map((row) =>
        row.expense_id
          ? { table: "expenses", id: row.expense_id }
          : { table: "tricount_entry_map", id: row.id }
      ),
    unchanged: entries.size - toWrite.length,
    unmatchedMembers: resolved.filter((r) => r.status === "unset").map((r) => r.name),
  }
}

/**
 * Whether a sync that found nothing to mirror may remove all `syncedCount`
 * ledger entries: null when it may, else the reason not to, as shown to the person.
 *
 * Tricount's response is undocumented, so an empty result more likely means its
 * shape drifted than that everything is gone. It is trusted only when the saved
 * mapping itself maps nobody and the registry is still readable. The mapping is
 * read as saved, not as resolved: a participant list that drifted, or a member
 * who left the household, also resolves to nobody, but nobody chose that.
 */
function refuseRemovingAll(
  registry: FetchedRegistry,
  memberMap: MemberMap,
  timeZone: string,
  syncedCount: number
): string | null {
  // Readable: were every participant mapped, some entry would be mirrored.
  const everyone = new Set(registry.members.map((m) => m.id))
  const readable = registry.entries.some((e) => mapReconcileEntry(e, everyone, timeZone))
  if (readable && !Object.values(memberMap).some(Boolean)) return null

  // The mapping editor lists only current participants: it can't help with others.
  const canRemap = registry.members.some((m) => memberMap[String(m.id)])
  return (
    `Tricount returned nothing that could be synced for your household in "${registry.title}", ` +
    `so its ${syncedCount} synced ${syncedCount === 1 ? "entry was" : "entries were"} kept. ` +
    "If that is right, use Unlink & delete. If not, " +
    (canRemap ? "check the member mapping or try again later." : "try again later.")
  )
}

type ExpenseFields = NonNullable<ReturnType<typeof expenseFields>>
type LedgerFields = ReturnType<typeof ledgerFields>

/**
 * The expense comes first: the ledger row refers to it. The writer sets the row's
 * `expense_id`, to the inserted or updated expense's id, else null.
 */
export interface EntryWrites {
  expense:
    | { action: "insert"; fields: ExpenseFields }
    | { action: "update"; id: string; fields: ExpenseFields }
    | { action: "delete"; id: string }
    | null
  ledgerRow:
    | { action: "insert"; fields: LedgerFields }
    | { action: "update"; id: string; fields: LedgerFields }
}

/** What to write for a planned entry, at the rate from its currency to the base currency. */
export function planEntryWrites(
  { entry, hash, ledgerRow }: PlannedEntry,
  rate: number,
  { categoryId, baseCurrency }: { categoryId: string; baseCurrency: string }
): EntryWrites {
  const fields = expenseFields(entry, rate, categoryId, baseCurrency)
  const expenseId = ledgerRow?.expense_id

  let expense: EntryWrites["expense"] = null
  if (fields) {
    expense = expenseId ? { action: "update", id: expenseId, fields } : { action: "insert", fields }
  } else if (expenseId) {
    expense = { action: "delete", id: expenseId }
  }

  const ledger = ledgerFields(entry, rate, hash)
  return {
    expense,
    // Deleting the expense cascades its ledger row away, so that one is inserted again.
    ledgerRow:
      ledgerRow && expense?.action !== "delete"
        ? { action: "update", id: ledgerRow.id, fields: ledger }
        : { action: "insert", fields: ledger },
  }
}

/**
 * The expense's column values. The amount is the full amount the household paid.
 *
 * Null when there is nothing to mirror: an outsider paid, the household received
 * the money (the app records spending only), or the converted amount rounds to 0
 * (e.g. 0.02 BRL), which the DB CHECK `converted_amount <> 0` would reject,
 * wedging every later sync on the same entry. Such an entry keeps only its
 * ledger row.
 */
function expenseFields(entry: ReconcileEntry, rate: number, categoryId: string, baseCurrency: string) {
  const amount = round2(entry.paidCents / 100)
  const convertedAmount = round2(amount * rate)
  if (convertedAmount <= 0) return null
  return {
    amount,
    currency: entry.currency,
    converted_amount: convertedAmount,
    converted_currency: baseCurrency,
    exchange_rate: rate,
    expense_date: entry.entryDate,
    description: entry.description,
    category_id: categoryId,
    is_cash: false,
  }
}

/** The ledger row's column values, with the signed amounts of the owe/owed balance. */
function ledgerFields(entry: ReconcileEntry, rate: number, hash: string) {
  return {
    entry_date: entry.entryDate,
    paid_converted_amount: round2((entry.paidCents / 100) * rate),
    share_converted_amount: round2((entry.shareCents / 100) * rate),
    content_hash: hash,
  }
}
