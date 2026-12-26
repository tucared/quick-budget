// What a sync has to change, decided without I/O: planSync compares Tricount
// with the ledger, entryToSave turns one planned entry and its rate into the
// values to store. sync.ts looks up the rates and does the writes, in order.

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

/** What {@link planSync} needs of a ledger row. */
export type LedgerRow = Pick<
  Database["public"]["Tables"]["tricount_entry_map"]["Row"],
  "id" | "tricount_entry_id" | "expense_id" | "content_hash"
>

/** A new or changed entry. What to store for it depends on its rate: {@link entryToSave}. */
export interface PlannedEntry {
  entry: ReconcileEntry
  hash: string
  isNew: boolean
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
    const ledgerRow = ledgerByEntry.get(entryId)
    const hash = contentHash({
      shareCents: entry.shareCents,
      paidCents: entry.paidCents,
      currency: entry.currency,
      expenseDate: entry.entryDate,
      description: entry.description,
    })
    if (ledgerRow?.content_hash !== hash) toWrite.push({ entry, hash, isNew: !ledgerRow })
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

/**
 * The arguments of save_tricount_entry for a planned entry, except the link, at
 * the rate from its currency to the base currency.
 *
 * The amounts are signed. The database adds an expense when the household paid,
 * so when `p_paid_converted_amount` is above 0: an outsider's payment is 0,
 * money received is negative, and a tiny amount can round to 0 (0.02 BRL).
 */
export function entryToSave({ entry, hash }: PlannedEntry, rate: number, baseCurrency: string) {
  return {
    p_tricount_entry_id: entry.tricountEntryId,
    p_content_hash: hash,
    p_entry_date: entry.entryDate,
    p_description: entry.description ?? undefined,
    p_currency: entry.currency,
    p_paid_amount: entry.paidCents / 100,
    p_base_currency: baseCurrency,
    p_exchange_rate: rate,
    p_paid_converted_amount: round2((entry.paidCents / 100) * rate),
    p_share_converted_amount: round2((entry.shareCents / 100) * rate),
  }
}
