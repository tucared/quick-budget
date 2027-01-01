import type { SupabaseClient } from "@supabase/supabase-js"
import { nextMonthString } from "@/lib/date-utils"
import { partitionBudgetSummary } from "@/lib/budget-utils"
import { orderCategories } from "@/lib/category-order"
import { PAGE_SIZE } from "@/lib/expense-rows"
import type {
  BudgetSummary,
  Category,
  Expense,
  ExpenseWithDetails,
  MonthlyBudgetTarget,
} from "@/lib/types"

// What client components load again on realtime / mutation success. The server loads
// the expenses and categories with these same functions. The budget summary and the target have their
// counterparts in src/lib/server/data.ts: keep those two in sync. RLS limits every
// query to the household; some take a householdId as well, for clarity.

export async function fetchBudgetAndAllowanceSummary(
  supabase: SupabaseClient,
  householdId: string,
  budgetMonth: string
): Promise<{
  data: { budgets: BudgetSummary[]; allowances: BudgetSummary[] } | null
  error: unknown
}> {
  const { data, error } = await supabase
    .from("budget_summary")
    .select("*")
    .eq("household_id", householdId)
    .eq("budget_month", budgetMonth)

  if (error || !data) {
    return { data: null, error }
  }

  return { data: partitionBudgetSummary(data), error: null }
}

export async function fetchMonthlyBudgetTarget(
  supabase: SupabaseClient,
  householdId: string,
  budgetMonth: string
): Promise<{ data: MonthlyBudgetTarget | null; error: unknown }> {
  const { data, error } = await supabase
    .from("monthly_budget_targets")
    .select("*")
    .eq("household_id", householdId)
    .eq("budget_month", budgetMonth)
    .maybeSingle()

  return { data, error }
}

/** The active categories, in the order this member sees them. */
export async function fetchCategories(
  supabase: SupabaseClient,
  userId: string | undefined
): Promise<{ data: Category[] | null; error: unknown }> {
  const { data, error } = await supabase.from("categories").select("*, tricount_links(id)").eq("is_active", true)
  if (error || !data) return { data: null, error }

  const categories = (data as (Category & { tricount_links: { id: string }[] })[]).map(
    ({ tricount_links: links, ...category }) => ({ ...category, isTricount: links.length > 0 })
  )
  return { data: orderCategories(categories, userId), error: null }
}

export interface BudgetTemplate {
  targetAmount: number | null
  /** The active shared categories, each with its `template_amount`. */
  categories: Category[]
}

export async function fetchBudgetTemplate(
  supabase: SupabaseClient,
  householdId: string
): Promise<{ data: BudgetTemplate | null; error: unknown }> {
  const [household, categories] = await Promise.all([
    supabase.from("households").select("template_target_amount").eq("id", householdId).single(),
    supabase
      .from("categories")
      .select("*")
      .eq("household_id", householdId)
      .eq("is_active", true)
      .eq("exclude_from_budget_total", false),
  ])

  if (!household.data || !categories.data) {
    return { data: null, error: household.error ?? categories.error }
  }

  return {
    data: { targetAmount: household.data.template_target_amount, categories: orderCategories(categories.data, undefined) },
    error: null,
  }
}

/**
 * What to select from `expenses` for a list, to pass to withSyncedFrom. The sync
 * saves an expense and its ledger row together, so one is never read without the other.
 */
export const EXPENSE_COLUMNS = "*, tricount_entry_map(tricount_links(title))"

type ExpenseWithLedger = Expense & { tricount_entry_map: { tricount_links: { title: string | null } | null }[] }

export function withSyncedFrom(data: unknown[] | null): ExpenseWithDetails[] {
  return ((data ?? []) as ExpenseWithLedger[]).map(({ tricount_entry_map: [entry], ...expense }) => ({
    ...expense,
    syncedFrom: entry ? entry.tricount_links?.title || "Tricount" : null,
  }))
}

/**
 * The page of expenses after a cursor, or the first one, newest first. A cursor (vs
 * .range()) keeps results stable when inserts arrive mid-scroll. The page includes
 * rows created in the same instant as the cursor: the two halves of a split are.
 * `limit` is for loading several pages again at once.
 */
export async function fetchExpensePage(
  supabase: SupabaseClient,
  after: Expense | null,
  limit = PAGE_SIZE
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  let query = supabase.from("expenses").select(EXPENSE_COLUMNS)
  if (after) {
    query = query.or(
      `expense_date.lt.${after.expense_date},and(expense_date.eq.${after.expense_date},created_at.lte.${after.created_at})`
    )
  }
  const { data, error } = await query
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit)

  return { data: data && withSyncedFrom(data), error }
}

export async function fetchExpensesById(
  supabase: SupabaseClient,
  ids: string[]
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  const { data, error } = await supabase.from("expenses").select(EXPENSE_COLUMNS).in("id", ids)

  return { data: data && withSyncedFrom(data), error }
}

/** The rows of one expense: two for a split. None when it no longer exists. */
export async function fetchWholeExpense(
  supabase: SupabaseClient,
  id: string
): Promise<{ data: Expense[] | null; error: unknown }> {
  const { data, error } = await supabase.from("expenses").select("*").eq("id", id)
  const group = data?.[0]?.split_group_id
  if (!group) return { data, error }
  return supabase.from("expenses").select("*").eq("split_group_id", group).limit(2)
}

export async function fetchMonthlyExpenses(
  supabase: SupabaseClient,
  budgetMonth: string
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_COLUMNS)
    .gte("expense_date", budgetMonth)
    .lt("expense_date", nextMonthString(budgetMonth))
    .order("expense_date", { ascending: true })

  return { data: data && withSyncedFrom(data), error }
}
