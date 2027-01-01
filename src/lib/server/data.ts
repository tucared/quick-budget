import { cache } from "react"
import { createServerSupabaseClient } from "@/lib/supabase"
import { format, subDays } from "date-fns"
import { partitionBudgetSummary } from "@/lib/budget-utils"
import { fetchExpensePage, fetchMonthlyExpenses } from "@/lib/client/data"
import { verifyAccessToken } from "@/lib/server/jwt-verify"
import { readLedger } from "@/lib/tricount/ledger"
import { CATEGORY_TILE_COUNT } from "@/lib/types"
import type {
  BudgetSummary,
  Category,
  ExpenseWithDetails,
  MonthlyBudgetTarget,
  TricountLink,
  UserData,
} from "@/lib/types"

/**
 * Request-scoped cached Supabase client.
 * React.cache ensures one client per server request, avoiding redundant
 * cookie reads and client instantiation across layout + page + data functions.
 */
const getSupabase = cache(() => createServerSupabaseClient())

/**
 * Server-side function to get authenticated user and their household.
 * Cached per request — safe to call from both layout and page without
 * triggering duplicate auth round-trips.
 *
 * Uses getSession() (a cookie read, no network call) then verifies the
 * access token signature locally via JWKS (no /auth/v1/user round-trip).
 * Claims are pulled from the verified payload — household_id is populated
 * by the private.custom_access_token_hook auth hook (see supabase/schemas/
 * 02_tables.sql and config.toml / Supabase dashboard for enablement).
 *
 * Returns null on missing session, invalid/expired token, absent household_id
 * claim, or a household that no longer exists. Callers redirect to /login on null.
 *
 * Throws when the household can't be read: with a guessed base currency, expenses
 * would be converted and stored in the wrong one.
 */
export const getServerUser = cache(async (): Promise<UserData | null> => {
  const supabase = await getSupabase()

  const {
    data: { session },
  } = await supabase.auth.getSession()

  const verdict = await verifyAccessToken(session?.access_token)
  if (!verdict.ok) return null

  const { claims } = verdict
  const householdId = claims.app_metadata?.household_id
  if (!householdId) return null

  // Base/secondary currency live on the households row (not the JWT) so a
  // currency change takes effect without a token refresh. One request-cached
  // query — RLS scopes it to the caller's own household.
  const { data: household, error } = await supabase
    .from("households")
    .select("base_currency, secondary_currency, template_target_amount")
    .eq("id", householdId)
    .maybeSingle()

  if (error) {
    throw new Error("Failed to fetch household", { cause: error })
  }
  if (!household) return null

  return {
    id: claims.sub,
    email: claims.email,
    fullName: claims.user_metadata?.full_name || claims.email?.split("@")[0] || "User",
    householdId,
    baseCurrency: household.base_currency,
    secondaryCurrency: household.secondary_currency,
    templateTargetAmount: household.template_target_amount,
  }
})

/**
 * Server-side function to fetch budgets and allowances for a given month
 * in a single query. Rows are partitioned in JS by `exclude_from_budget_total`
 * so the budget_summary view is hit once per page load instead of twice.
 * RLS filters by the caller's household — no explicit household_id needed.
 *
 * Throws on error, unlike the functions below: an empty month would open the
 * budget editor with zeros, and the member would type a new budget over the one there is.
 */
export async function getBudgetAndAllowanceSummary(
  budgetMonth: string
): Promise<{ budgets: BudgetSummary[]; allowances: BudgetSummary[] }> {
  const supabase = await getSupabase()

  const { data, error } = await supabase
    .from("budget_summary")
    .select("*")
    .eq("budget_month", budgetMonth)
    .order("category_name", { ascending: true })

  if (error) {
    throw new Error("Failed to fetch budget summary", { cause: error })
  }

  return partitionBudgetSummary(data ?? [])
}

/**
 * Server-side function to fetch the monthly budget target for a given month.
 * Returns null when no target has been set for the month.
 * RLS filters by the caller's household — no explicit household_id needed.
 */
export async function getMonthlyBudgetTarget(
  budgetMonth: string
): Promise<MonthlyBudgetTarget | null> {
  const supabase = await getSupabase()

  const { data, error } = await supabase
    .from("monthly_budget_targets")
    .select("*")
    .eq("budget_month", budgetMonth)
    .maybeSingle()

  if (error) {
    console.error("Failed to fetch monthly budget target:", error)
    return null
  }

  return data
}

/**
 * The active categories and the expenses: of a month (for /budget), or else the
 * newest ones, the first page of /expenses. `syncedFrom` comes in the same query:
 * looking it up in the whole ledger would take longer the more was ever synced.
 */
export async function getExpensesAndCategories(
  budgetMonth?: string
): Promise<{ expenses: ExpenseWithDetails[]; categories: Category[] }> {
  const supabase = await getSupabase()

  const [expenses, categories] = await Promise.all([
    budgetMonth ? fetchMonthlyExpenses(supabase, budgetMonth) : fetchExpensePage(supabase, null),
    supabase.from("categories").select("*").eq("is_active", true),
  ])

  const error = expenses.error ?? categories.error
  if (error) {
    console.error("Failed to fetch expenses and categories:", error)
    return { expenses: [], categories: [] }
  }

  return { expenses: expenses.data ?? [], categories: categories.data ?? [] }
}

/**
 * Server-side function to fetch the household's linked tricounts.
 * RLS filters by the caller's household — no explicit household_id needed.
 */
export async function getTricountLinks(): Promise<TricountLink[]> {
  const supabase = await getSupabase()

  const { data, error } = await supabase
    .from("tricount_links")
    .select("*")
    .order("created_at", { ascending: true })

  if (error) {
    console.error("Failed to fetch tricount links:", error)
    return []
  }

  return data ?? []
}

/**
 * Server-side function to fetch the household's members (for member mapping).
 * RLS filters by the caller's household — no explicit household_id needed.
 */
export async function getHouseholdUsers(): Promise<
  { id: string; full_name: string | null; email: string }[]
> {
  const supabase = await getSupabase()

  const { data, error } = await supabase
    .from("users")
    .select("id, full_name, email")

  if (error) {
    console.error("Failed to fetch household users:", error)
    return []
  }

  return data ?? []
}

/** Per-link signed owe/owed totals (paid & consumed, base currency) for the Tricount page. */
export interface TricountLinkBalance {
  paid: number
  share: number
}

/**
 * Per-link owe/owed totals across all months, in the base currency: for each link, the signed
 * sums of `paid_converted_amount` and `share_converted_amount` over its
 * reconciled entries (NORMAL + INCOME). The Tricount page renders the full breakdown
 * (you paid / your share / net). RLS scopes to the caller's household.
 */
export async function getTricountLinkBalances(): Promise<Record<string, TricountLinkBalance>> {
  const supabase = await getSupabase()

  const { data, error } = await readLedger(supabase)

  if (error) {
    console.error("Failed to fetch tricount link balances:", error)
    return {}
  }

  // Accumulate in integer cents to avoid float drift, then convert back.
  const cents = new Map<string, { paid: number; share: number }>()
  for (const r of data) {
    const acc = cents.get(r.link_id) ?? { paid: 0, share: 0 }
    acc.paid += Math.round(Number(r.paid_converted_amount) * 100)
    acc.share += Math.round(Number(r.share_converted_amount) * 100)
    cents.set(r.link_id, acc)
  }

  const result: Record<string, TricountLinkBalance> = {}
  for (const [linkId, acc] of cents) {
    result[linkId] = { paid: acc.paid / 100, share: acc.share / 100 }
  }
  return result
}

/**
 * Compute the most-used category IDs from a set of recent expenses.
 * Counts active categories used within the last 30 days, ordered by
 * frequency. Runs in TypeScript on already-fetched data — no extra DB
 * round-trip.
 *
 * Note: if the caller passes fewer than 30 days' worth of expenses, the
 * result is based on whatever window those expenses cover.
 */
export function computeTopCategoryIds(
  expenses: ExpenseWithDetails[],
  activeCategories: Category[],
  limit = CATEGORY_TILE_COUNT
): string[] {
  const activeIds = new Set(activeCategories.map((c) => c.id))
  const cutoff = format(subDays(new Date(), 30), "yyyy-MM-dd")

  const counts = new Map<string, number>()
  for (const e of expenses) {
    if (!e.category_id) continue
    if (!activeIds.has(e.category_id)) continue
    if (e.expense_date < cutoff) continue
    counts.set(e.category_id, (counts.get(e.category_id) ?? 0) + 1)
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id)
}
