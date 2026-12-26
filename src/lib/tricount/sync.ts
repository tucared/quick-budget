import "server-only"
import { randomUUID } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"
import { fetchExchangeRate } from "@/lib/exchange-rate-api"
import { getErrorMessage } from "@/lib/error-handler"
import { round2 } from "@/lib/split-utils"
import { fetchRegistry } from "./client"
import {
  resolveMembers,
  mapReconcileEntry,
  contentHash,
  type HouseholdUser,
  type MemberMap,
  type ReconcileEntry,
} from "./mapping"
import type { FetchedRegistry } from "./types"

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

/**
 * A sync failure whose message is written for the user and surfaced verbatim
 * (unlike other sync errors, which are laundered) because the situation needs
 * a human decision.
 */
export class UserFacingSyncError extends Error {}

/**
 * Raised by the shape-drift guard in {@link runSync}: nothing is left to mirror
 * while the ledger still has rows, and {@link refuseRemovingAll} doesn't trust it.
 */
export class EmptyRegistryError extends UserFacingSyncError {}

/**
 * Whether a sync that found nothing to mirror may remove all `syncedCount`
 * ledger entries: null when it may, else the reason not to, for the user.
 *
 * Tricount's response is undocumented, so an empty result more likely means its
 * shape drifted than that everything is gone. It is trusted only when the saved
 * mapping itself maps nobody and the registry is still readable. The mapping is
 * read as saved, not as resolved: a member list that drifted, or a user who left
 * the household, also resolves to nobody, but nobody chose that.
 */
export function refuseRemovingAll(
  registry: FetchedRegistry,
  memberMap: MemberMap,
  timeZone: string,
  syncedCount: number
): string | null {
  const refuse = (finding: string, wayOut: string) =>
    `"${registry.title}" ${finding} while ${syncedCount} synced ` +
    `${syncedCount === 1 ? "entry exists" : "entries exist"} — sync aborted to avoid ` +
    `deleting them. ${wayOut}`

  if (registry.entries.length === 0) {
    return refuse(
      "returned no entries",
      "If this tricount was genuinely emptied, use Unlink & delete."
    )
  }
  // Readable: were every participant mapped, some entry would be mirrored.
  const everyone = new Set(registry.members.map((m) => m.id))
  if (!registry.entries.some((e) => mapReconcileEntry(e, everyone, timeZone))) {
    return refuse(
      "returned no expense or income that could be read",
      "If this tricount genuinely has none left, use Unlink & delete."
    )
  }
  if (Object.values(memberMap).some(Boolean)) {
    return refuse(
      "returned no entry involving anyone mapped to a household member",
      "Check the member mapping, or use Unlink & delete if your household has no part in it anymore."
    )
  }
  return null
}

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
 * Build the expense column values for an entry at a resolved cross-rate (entry
 * currency → household base currency). The amount is the full amount the
 * household paid.
 *
 * Null when there is nothing to mirror: an outsider paid, the household received
 * the money (the app records spending only), or the converted amount rounds to 0 (e.g. 0.02 BRL), which the DB CHECK `converted_amount <> 0`
 * would reject, wedging every later sync on the same entry. Such an entry keeps
 * only its ledger row. Exported for unit tests.
 */
export function expenseFields(
  rc: ReconcileEntry,
  rate: number,
  categoryId: string,
  baseCurrency: string
) {
  const amount = round2(rc.paidCents / 100)
  const convertedAmount = round2(amount * rate)
  if (convertedAmount <= 0) return null
  return {
    amount,
    currency: rc.currency,
    converted_amount: convertedAmount,
    converted_currency: baseCurrency,
    exchange_rate: rate,
    expense_date: rc.entryDate,
    description: rc.description,
    category_id: categoryId,
    is_cash: false,
  }
}

/**
 * Reconcile one linked tricount into Quick Budget expenses.
 *
 * Pulls the full registry (all months), resolves each member to a household
 * user via the explicit `link.member_map` only (no name auto-match; members
 * absent from the map are uncounted), and upserts the tricount_entry_map ledger:
 * new entries are inserted, changed ones updated, and entries that disappeared
 * (deleted, became settlements, dropped to a zero household stake, or whose
 * member was un-mapped) removed. Every reconcilable entry — NORMAL expenses AND
 * INCOME — gets a ledger row carrying the signed owe/owed amounts (paid vs
 * consumed). Entries a household member paid also mirror that amount as an
 * expense in the shared Tricount category (the row's `expense_id`); when an
 * outsider paid, or money came in, there is none. Entries needing a rate that
 * couldn't be confirmed this run are left untouched (`skippedForRate`). The
 * tricount title is surfaced as a read-only UI tag, not prefixed into the
 * description. Runs in the caller's session, so RLS scopes every write to their
 * household.
 */
export async function runSync(
  supabase: DB,
  opts: { userId: string; householdId: string; baseCurrency: string; link: TricountLink }
): Promise<SyncResult> {
  const { userId, householdId, baseCurrency, link } = opts

  // expenses.category_id is NOT NULL, but default_category_id is ON DELETE
  // SET NULL — a link whose Tricount category was deleted can't mirror
  // anything. Fail fast with an actionable message instead of letting every
  // expense insert hit the constraint.
  const defaultCategoryId = link.default_category_id
  if (!defaultCategoryId) {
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

  const manual = (link.member_map ?? {}) as MemberMap
  const { resolved, householdMemberIds } = resolveMembers(
    registry.members,
    (users ?? []) as HouseholdUser[],
    manual
  )
  const householdIdSet = new Set(householdMemberIds)
  // Members still awaiting an explicit decision (not counted until mapped).
  const unmatchedMembers = resolved.filter((r) => r.status === "unset").map((r) => r.name)

  // Desired state, keyed by tricount entry id.
  const desired = new Map<number, { rc: ReconcileEntry; hash: string }>()
  for (const entry of registry.entries) {
    const rc = mapReconcileEntry(entry, householdIdSet, link.timezone)
    if (!rc) continue
    const hash = contentHash({
      shareCents: rc.shareCents,
      paidCents: rc.paidCents,
      currency: rc.currency,
      expenseDate: rc.entryDate,
      description: rc.description,
    })
    desired.set(rc.tricountEntryId, { rc, hash })
  }

  // Current state from the idempotency ledger. `expense_id` is null when
  // the household paid nothing (reconciled, but not mirrored as an expense).
  const { data: existingRows, error: mapError } = await supabase
    .from("tricount_entry_map")
    .select("id, tricount_entry_id, expense_id, content_hash")
    .eq("link_id", link.id)
  if (mapError) throw new Error(`Failed to load sync map: ${mapError.message}`)

  const existing = new Map<
    number,
    { id: string; expense_id: string | null; content_hash: string }
  >()
  for (const r of existingRows ?? []) {
    existing.set(r.tricount_entry_id, {
      id: r.id,
      expense_id: r.expense_id,
      content_hash: r.content_hash,
    })
  }

  // Shape-drift guard: with nothing desired, the removal loop below would delete
  // every mirrored expense. Unless the mapping asks for that, abort this link and
  // let a later good sync self-heal.
  if (desired.size === 0 && existing.size > 0) {
    const refusal = refuseRemovingAll(registry, manual, link.timezone, existing.size)
    if (refusal) throw new EmptyRegistryError(refusal)
  }

  const rateCache = new Map<string, number | null>()

  // A reconcilable entry is unchanged (skippable) when its prior ledger row's
  // hash matches. Shared by the prefetch and write loops below so the two
  // passes over `desired` can't drift on what counts as "needs writing".
  const isUnchanged = (entryId: number, hash: string): boolean => {
    const prior = existing.get(entryId)
    return !!prior && prior.content_hash === hash
  }

  // Warm the rate cache before the write loop: resolve the distinct
  // (currency, date) rate_to_eur lookups that will actually be needed (skipping
  // unchanged entries, and currencies equal to the base — which need no lookup)
  // concurrently, so the sequential loop below reads them from cache instead of
  // awaiting a lookup per entry. Both legs of the cross-rate are warmed: the
  // entry currency and the household base currency (unless base is EUR, which
  // resolves to 1 without a lookup). Writes stay sequential — the unique-ledger
  // rollback guard depends on that ordering.
  const rateKeys = new Map<string, { currency: string; date: string }>()
  const warm = (currency: string, date: string) => {
    if (currency === "EUR") return
    rateKeys.set(`${currency}:${date}`, { currency, date })
  }
  for (const [entryId, { rc, hash }] of desired) {
    if (isUnchanged(entryId, hash)) continue
    if (rc.currency === baseCurrency) continue
    warm(rc.currency, rc.entryDate)
    warm(baseCurrency, rc.entryDate)
  }
  await Promise.all(
    Array.from(rateKeys.values()).map((k) =>
      getRateToEur(supabase, k.currency, k.date, rateCache)
    )
  )

  let created = 0
  let updated = 0
  let deleted = 0
  let skipped = 0
  let skippedForRate = 0

  for (const [entryId, { rc, hash }] of desired) {
    const prior = existing.get(entryId)

    if (isUnchanged(entryId, hash)) {
      skipped++
      continue
    }

    const rate = await getRateToBase(supabase, rc.currency, baseCurrency, rc.entryDate, rateCache)
    if (rate == null) {
      // No confirmed rate this run (entry-currency or base-currency leg) —
      // leave the entry untouched (no ledger row, no expense) so the next sync
      // retries it with a real rate. Writing now would bake the wrong rate in
      // forever, since contentHash excludes the rate and a hash-unchanged entry
      // is never re-reconciled.
      skippedForRate++
      continue
    }
    const fields = expenseFields(rc, rate, defaultCategoryId, baseCurrency)
    // Signed base-currency reconciliation amounts, stored on the ledger row.
    const ledgerFields = {
      entry_date: rc.entryDate,
      paid_converted_amount: round2((rc.paidCents / 100) * rate),
      share_converted_amount: round2((rc.shareCents / 100) * rate),
      content_hash: hash,
    }

    if (prior) {
      // Changed entry — reconcile the mirrored expense to the desired presence.
      let expenseId = prior.expense_id
      if (fields) {
        if (expenseId) {
          const { error } = await supabase.from("expenses").update(fields).eq("id", expenseId)
          if (error) throw new Error(`Failed to update expense: ${error.message}`)
        } else {
          // Entry gained an expense (e.g. the payer changed to a member).
          expenseId = randomUUID()
          const { error } = await supabase.from("expenses").insert({
            id: expenseId,
            household_id: householdId,
            logged_by_user_id: userId,
            ...fields,
          })
          if (error) throw new Error(`Failed to insert expense: ${error.message}`)
        }
      } else if (expenseId) {
        // Entry lost its expense (e.g. the payer changed to an outsider).
        // Deleting it cascades the ledger row away, so we re-insert a fresh
        // expense-less row.
        const { error } = await supabase.from("expenses").delete().eq("id", expenseId)
        if (error) throw new Error(`Failed to delete expense: ${error.message}`)
        expenseId = null
      }

      if (prior.expense_id && !expenseId) {
        // The prior ledger row was cascaded away with its expense — re-create it.
        const { error } = await supabase.from("tricount_entry_map").insert({
          household_id: householdId,
          link_id: link.id,
          tricount_entry_id: entryId,
          expense_id: null,
          ...ledgerFields,
        })
        if (error) throw new Error(`Failed to insert sync map: ${error.message}`)
      } else {
        const { error } = await supabase
          .from("tricount_entry_map")
          .update({ expense_id: expenseId, ...ledgerFields })
          .eq("id", prior.id)
        if (error) {
          // The ledger doesn't know an expense added just above, so the next
          // sync would add it again: take it back.
          if (expenseId && !prior.expense_id) {
            await supabase.from("expenses").delete().eq("id", expenseId)
          }
          throw new Error(`Failed to update sync map: ${error.message}`)
        }
      }
      updated++
    } else {
      // New entry — insert the expense, if any, then claim it in the ledger.
      let expenseId: string | null = null
      if (fields) {
        expenseId = randomUUID()
        const { error: insErr } = await supabase.from("expenses").insert({
          id: expenseId,
          household_id: householdId,
          logged_by_user_id: userId,
          ...fields,
        })
        if (insErr) throw new Error(`Failed to insert expense: ${insErr.message}`)
      }

      const { error: mapInsErr } = await supabase.from("tricount_entry_map").insert({
        household_id: householdId,
        link_id: link.id,
        tricount_entry_id: entryId,
        expense_id: expenseId,
        ...ledgerFields,
      })
      if (mapInsErr) {
        // Roll back the expense we just created so we don't leave a duplicate.
        if (expenseId) await supabase.from("expenses").delete().eq("id", expenseId)
        // 23505 = unique_violation → a concurrent sync already claimed this entry.
        if (mapInsErr.code !== "23505") {
          throw new Error(`Failed to insert sync map: ${mapInsErr.message}`)
        }
        skipped++
        continue
      }
      created++
    }
  }

  // Reconcile removals: ledger entries no longer present in the desired set.
  for (const [entryId, prior] of existing) {
    if (desired.has(entryId)) continue
    if (prior.expense_id) {
      // Deleting the expense cascades the map row away (FK ON DELETE CASCADE).
      const { error: delErr } = await supabase.from("expenses").delete().eq("id", prior.expense_id)
      if (delErr) throw new Error(`Failed to delete expense: ${delErr.message}`)
    } else {
      // No expense to cascade — drop the ledger row directly.
      const { error: delErr } = await supabase
        .from("tricount_entry_map")
        .delete()
        .eq("id", prior.id)
      if (delErr) throw new Error(`Failed to delete sync map: ${delErr.message}`)
    }
    deleted++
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

  return { title: registry.title, created, updated, deleted, skipped, skippedForRate, unmatchedMembers }
}

/** Reconcile every *active* tricount linked to a household (paused ones are skipped). */
// Auto-sync (on app load) skips a link that was reconciled this recently, so a
// session reload — or the other partner opening the app moments later — doesn't
// re-hit Tricount's undocumented API. `last_synced_at` is server-side on the
// link row, so the throttle dedupes across both partners and all tabs/devices.
// Manual "Sync"/"Sync all" pass auto=false and always force a fresh pull.
export const AUTO_SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000

export type LinkSyncOutcome = {
  linkId: string
  title: string
  result?: SyncResult
  error?: string
  throttled?: boolean
}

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
      // (the shape-drift "registry empty" abort keeps its distinct text).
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
