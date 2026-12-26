import "server-only"
import { randomUUID } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"
import { fetchExchangeRate } from "@/lib/exchange-rate-api"
import { getErrorMessage } from "@/lib/error-handler"
import { fetchRegistry } from "./client"
import { UserFacingSyncError } from "./errors"
import type { HouseholdUser, MemberMap, ReconcileEntry } from "./mapping"
import { planEntryWrites, planSync, type EntryWrites } from "./sync-plan"

type DB = SupabaseClient<Database>
type TricountLink = Database["public"]["Tables"]["tricount_links"]["Row"]

export interface SyncResult {
  title: string
  created: number
  updated: number
  deleted: number
  skipped: number
  // Entries left untouched because no confirmed rate could be fetched this run
  // (Frankfurter down / unknown currency, on either the entry currency or the
  // household base currency leg of the cross-rate) — retried on the next sync.
  skippedForRate: number
  unmatchedMembers: string[]
}

/** Raised when {@link planSync} refuses to remove every synced entry. */
export class NothingToSyncError extends UserFacingSyncError {}

/**
 * User-facing message for a failed sync. Raw error detail (Postgres text,
 * upstream HTTP bodies) must never reach the client — callers log it
 * server-side via console.error; everything else is laundered through the
 * shared getErrorMessage() patterns. UserFacingSyncError keeps its own
 * distinct, self-explanatory message.
 */
export function publicSyncErrorMessage(error: unknown): string {
  if (error instanceof UserFacingSyncError) return error.message
  return getErrorMessage(error)
}

/**
 * Resolve currency → rate_to_eur for a date, reusing the exchange_rates cache
 * (and Frankfurter) exactly like /api/exchange-rates. Returns null when no
 * confirmed rate is available (Frankfurter down / unknown currency) — never a
 * hardcoded fallback: contentHash excludes the rate, so a fallback written now
 * would be baked in forever. Callers skip the entry and retry next sync.
 * `cache` memoizes within a single sync run (including misses) to avoid
 * duplicate lookups.
 */
async function getRateToEur(
  supabase: DB,
  currency: string,
  date: string,
  cache: Map<string, number | null>
): Promise<number | null> {
  if (currency === "EUR") return 1
  const key = `${currency}:${date}`
  if (cache.has(key)) return cache.get(key) ?? null

  const { data: cached } = await supabase
    .from("exchange_rates")
    .select("rate_to_eur")
    .eq("currency", currency)
    .eq("rate_date", date)
    .maybeSingle()

  if (cached) {
    const rate = Number(cached.rate_to_eur)
    cache.set(key, rate)
    return rate
  }

  try {
    const rate = await fetchExchangeRate(currency, date)
    // Cache confirmed rates (best-effort; ignore insert races/errors).
    await supabase.from("exchange_rates").insert({ currency, rate_date: date, rate_to_eur: rate })
    cache.set(key, rate)
    return rate
  } catch {
    // No confirmed rate this run — memoize the miss so we don't re-hit a dead
    // Frankfurter for every entry sharing this (currency, date).
    cache.set(key, null)
    return null
  }
}

/**
 * Resolve the cross-rate from `currency` into the household's `baseCurrency` for
 * a date: rate(currency → base) = rate_to_eur(currency) / rate_to_eur(base),
 * off the EUR-pivoted exchange_rates cache. Returns 1 when the entry is already
 * in the base currency, and null when *either* leg can't be confirmed this run
 * (so the caller skips the entry and retries next sync, exactly like a missing
 * entry-currency rate). The base currency is EUR for the original household, so
 * its leg short-circuits to 1 with no lookup.
 */
async function getRateToBase(
  supabase: DB,
  currency: string,
  baseCurrency: string,
  date: string,
  cache: Map<string, number | null>
): Promise<number | null> {
  if (currency === baseCurrency) return 1
  const fromRate = await getRateToEur(supabase, currency, date, cache)
  if (fromRate == null) return null
  const baseRate = await getRateToEur(supabase, baseCurrency, date, cache)
  if (baseRate == null || baseRate === 0) return null
  return fromRate / baseRate
}

/**
 * Warm the rate cache before the write loop: resolve the distinct
 * (currency, date) rate_to_eur lookups these entries need (none when the
 * currency is the base) concurrently, so the sequential loop reads them from
 * cache instead of awaiting a lookup per entry. Both legs of the cross-rate are
 * warmed: the entry currency and the household base currency (unless either is
 * EUR, which resolves to 1 without a lookup).
 */
async function warmRates(
  supabase: DB,
  entries: ReconcileEntry[],
  baseCurrency: string,
  cache: Map<string, number | null>
): Promise<void> {
  const rateKeys = new Map<string, { currency: string; date: string }>()
  const warm = (currency: string, date: string) => {
    if (currency === "EUR") return
    rateKeys.set(`${currency}:${date}`, { currency, date })
  }
  for (const { currency, entryDate } of entries) {
    if (currency === baseCurrency) continue
    warm(currency, entryDate)
    warm(baseCurrency, entryDate)
  }
  await Promise.all(
    Array.from(rateKeys.values()).map((k) => getRateToEur(supabase, k.currency, k.date, cache))
  )
}

/**
 * Reconcile one linked tricount into Quick Budget expenses.
 *
 * Pulls the full registry (all months), lets {@link planSync} compare it with
 * the tricount_entry_map ledger, and writes the result: new and changed entries
 * first, removals last. Every reconcilable entry gets a ledger row; one a
 * household member paid is also mirrored as an expense in the shared Tricount
 * category. Entries needing a rate that couldn't be confirmed this run are left
 * untouched (`skippedForRate`). A failure stops the sync and leaves what was
 * written: the next one picks up the rest. Runs in the caller's session, so RLS
 * scopes every write to their household.
 */
export async function runSync(
  supabase: DB,
  opts: { userId: string; householdId: string; baseCurrency: string; link: TricountLink }
): Promise<SyncResult> {
  const { householdId, baseCurrency, link } = opts

  // expenses.category_id is NOT NULL, but default_category_id is ON DELETE
  // SET NULL — a link whose Tricount category was deleted can't mirror
  // anything. Fail fast with an actionable message instead of letting every
  // expense insert hit the constraint.
  const categoryId = link.default_category_id
  if (!categoryId) {
    throw new UserFacingSyncError(
      `"${link.title ?? link.public_identifier_token}" has no Tricount category ` +
        `(it was deleted) — unlink and reconnect the tricount to recreate it.`
    )
  }

  const registry = await fetchRegistry(link.public_identifier_token)

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, full_name, email")
    .eq("household_id", householdId)
  if (usersError) throw new Error(`Failed to load household users: ${usersError.message}`)

  const { data: ledger, error: mapError } = await supabase
    .from("tricount_entry_map")
    .select("id, tricount_entry_id, expense_id, content_hash")
    .eq("link_id", link.id)
  if (mapError) throw new Error(`Failed to load sync map: ${mapError.message}`)

  const plan = planSync({
    registry,
    memberMap: (link.member_map ?? {}) as MemberMap,
    users: (users ?? []) as HouseholdUser[],
    timeZone: link.timezone,
    ledger: ledger ?? [],
  })
  if ("refusal" in plan) throw new NothingToSyncError(plan.refusal)

  const rateCache = new Map<string, number | null>()
  await warmRates(supabase, plan.toWrite.map((p) => p.entry), baseCurrency, rateCache)

  let created = 0
  let updated = 0
  let skipped = plan.unchanged
  let skippedForRate = 0

  // One at a time, so a failure stops the sync before the next entry.
  for (const planned of plan.toWrite) {
    const { tricountEntryId, currency, entryDate } = planned.entry
    const rate = await getRateToBase(supabase, currency, baseCurrency, entryDate, rateCache)
    if (rate == null) {
      // Writing now would bake the wrong rate in forever, since contentHash
      // excludes the rate and a hash-unchanged entry is never re-reconciled.
      skippedForRate++
      continue
    }

    const writes = planEntryWrites(planned, rate, { categoryId, baseCurrency })
    const ledgerError = await writeEntry(supabase, opts, tricountEntryId, writes)
    if (!ledgerError) {
      if (planned.ledgerRow) updated++
      else created++
    } else if (!planned.ledgerRow && ledgerError.code === "23505") {
      // unique_violation → a concurrent sync already claimed this new entry.
      skipped++
    } else {
      throw new Error(`Failed to ${writes.ledgerRow.action} sync map: ${ledgerError.message}`)
    }
  }

  for (const { table, id } of plan.toRemove) {
    const { error } = await supabase.from(table).delete().eq("id", id)
    if (error) {
      const what = table === "expenses" ? "expense" : "sync map"
      throw new Error(`Failed to delete ${what}: ${error.message}`)
    }
  }

  // Refresh cached title + member list (for the mapping editor) and timestamp.
  // member_map is left untouched so manual overrides persist.
  await supabase
    .from("tricount_links")
    .update({
      title: registry.title,
      members: registry.members,
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", link.id)

  return {
    title: registry.title,
    created,
    updated,
    deleted: plan.toRemove.length,
    skipped,
    skippedForRate,
    unmatchedMembers: plan.unmatchedMembers,
  }
}

/**
 * Write one entry: its expense, then the ledger row that refers to it. Returns
 * the ledger row's error, after taking back an expense added just before: the
 * ledger doesn't know it, so the next sync would add it again. Throws when the
 * expense itself can't be written.
 */
async function writeEntry(
  supabase: DB,
  { userId, householdId, link }: { userId: string; householdId: string; link: TricountLink },
  tricountEntryId: number,
  { expense, ledgerRow }: EntryWrites
) {
  let expenseId: string | null = null
  if (expense?.action === "insert") {
    expenseId = randomUUID()
    const { error } = await supabase.from("expenses").insert({
      id: expenseId,
      household_id: householdId,
      logged_by_user_id: userId,
      ...expense.fields,
    })
    if (error) throw new Error(`Failed to insert expense: ${error.message}`)
  } else if (expense?.action === "update") {
    expenseId = expense.id
    const { error } = await supabase.from("expenses").update(expense.fields).eq("id", expenseId)
    if (error) throw new Error(`Failed to update expense: ${error.message}`)
  } else if (expense?.action === "delete") {
    const { error } = await supabase.from("expenses").delete().eq("id", expense.id)
    if (error) throw new Error(`Failed to delete expense: ${error.message}`)
  }

  const { error } =
    ledgerRow.action === "insert"
      ? await supabase.from("tricount_entry_map").insert({
          household_id: householdId,
          link_id: link.id,
          tricount_entry_id: tricountEntryId,
          expense_id: expenseId,
          ...ledgerRow.fields,
        })
      : await supabase
          .from("tricount_entry_map")
          .update({ expense_id: expenseId, ...ledgerRow.fields })
          .eq("id", ledgerRow.id)

  if (error && expense?.action === "insert" && expenseId) {
    await supabase.from("expenses").delete().eq("id", expenseId)
  }
  return error
}

// Auto-sync (on app load) skips a link that was reconciled this recently, so a
// session reload — or the other member opening the app moments later — doesn't
// re-hit Tricount's undocumented API. `last_synced_at` is server-side on the
// link row, so the throttle dedupes across both members and all tabs/devices.
// Manual "Sync"/"Sync all" pass auto=false and always force a fresh pull.
export const AUTO_SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000

export type LinkSyncOutcome = {
  linkId: string
  title: string
  result?: SyncResult
  error?: string
  throttled?: boolean
}

/** Reconcile every *active* tricount linked to a household (paused ones are skipped). */
export async function runSyncAll(
  supabase: DB,
  opts: { userId: string; householdId: string; auto?: boolean }
): Promise<LinkSyncOutcome[]> {
  // Resolve the household's base currency once — every mirrored expense and
  // ledger amount is denominated in it (EUR for the original household).
  const { data: household, error: householdError } = await supabase
    .from("households")
    .select("base_currency")
    .eq("id", opts.householdId)
    .maybeSingle()
  if (householdError) throw new Error(`Failed to load household: ${householdError.message}`)
  const baseCurrency = household?.base_currency ?? "EUR"

  const { data: links, error } = await supabase
    .from("tricount_links")
    .select("*")
    .eq("household_id", opts.householdId)
    .eq("is_active", true)
  if (error) throw new Error(`Failed to load tricount links: ${error.message}`)

  const out: LinkSyncOutcome[] = []
  for (const link of links ?? []) {
    if (opts.auto && link.last_synced_at) {
      const age = Date.now() - new Date(link.last_synced_at).getTime()
      if (age >= 0 && age < AUTO_SYNC_MIN_INTERVAL_MS) {
        out.push({ linkId: link.id, title: link.title ?? "tricount", throttled: true })
        continue
      }
    }
    try {
      const result = await runSync(supabase, { userId: opts.userId, householdId: opts.householdId, baseCurrency, link })
      out.push({ linkId: link.id, title: result.title, result })
    } catch (e) {
      // Raw detail stays server-side; the Sync tab gets a laundered message
      // (a UserFacingSyncError keeps its own text).
      console.error(`Tricount sync failed for link ${link.id}:`, e)
      out.push({
        linkId: link.id,
        title: link.title ?? "tricount",
        error: publicSyncErrorMessage(e),
      })
    }
  }
  return out
}
