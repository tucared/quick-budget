import type { SupabaseClient } from "@supabase/supabase-js"
import { nextMonthString } from "@/lib/date-utils"
import { pickedSources, POOL, type MoneyPlan } from "@/lib/add-money"
import type { ExpensePart } from "@/lib/expense-plan"
import { PAGE_SIZE } from "@/lib/expense-rows"
import { toDecimal, type Cents } from "@/lib/money"
import type {
  BudgetSummary,
  Category,
  Expense,
  ExpenseWithDetails,
  MonthlyBudgetTarget,
} from "@/lib/types"

// Client-side counterparts to src/lib/server/data.ts. The two files MUST stay
// in sync — server components fetch initial data via the server file, then
// client components re-fetch the same shapes here on realtime / mutation
// success. Server functions rely solely on RLS; client callers pass an
// explicit householdId for clarity (also enforced by RLS on the database
// side).
//
// The writes are at the end. They take cents: this is where those become the
// decimals of the database (see money.ts).

/** The month's budget_summary. budgetMonthOf puts the rows in order. */
export async function fetchBudgetRows(
  supabase: SupabaseClient,
  householdId: string,
  budgetMonth: string
): Promise<{ data: BudgetSummary[] | null; error: unknown }> {
  return supabase
    .from("budget_summary")
    .select("*")
    .eq("household_id", householdId)
    .eq("budget_month", budgetMonth)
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
 */
export async function fetchExpensePage(
  supabase: SupabaseClient,
  after: Expense | null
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
    .limit(PAGE_SIZE)

  return { data: data && withSyncedFrom(data), error }
}

export async function fetchExpensesById(
  supabase: SupabaseClient,
  ids: string[]
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  const { data, error } = await supabase.from("expenses").select(EXPENSE_COLUMNS).in("id", ids)

  return { data: data && withSyncedFrom(data), error }
}

/** Both halves of a split expense. */
export async function fetchSplit(
  supabase: SupabaseClient,
  splitGroupId: string
): Promise<{ data: Expense[] | null; error: unknown }> {
  return supabase.from("expenses").select("*").eq("split_group_id", splitGroupId)
}

export const SEARCH_LIMIT = 50

/** The newest expenses whose description or category contains the text. */
export async function searchExpenses(
  supabase: SupabaseClient,
  text: string,
  categories: Category[]
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  // Characters that mean something to PostgREST or ILIKE. Nobody searches for them.
  const query = text.replace(/[%_,()\\:*]/g, "").trim()
  if (!query) return { data: [], error: null }

  const inCategories = categories.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())).map((c) => c.id)
  const filters = [`description.ilike.%${query}%`]
  if (inCategories.length > 0) filters.push(`category_id.in.(${inCategories.join(",")})`)
  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_COLUMNS)
    .or(filters.join(","))
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(SEARCH_LIMIT)

  return { data: data && withSyncedFrom(data), error }
}

export async function fetchMonthlyExpenses(
  supabase: SupabaseClient,
  householdId: string,
  budgetMonth: string
): Promise<{ data: ExpenseWithDetails[] | null; error: unknown }> {
  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_COLUMNS)
    .eq("household_id", householdId)
    .gte("expense_date", budgetMonth)
    .lt("expense_date", nextMonthString(budgetMonth))
    .order("expense_date", { ascending: true })

  return { data: data && withSyncedFrom(data), error }
}

/** Carries out a plan that misses nothing: all of it, or on an error nothing. */
export async function addMoney(
  supabase: SupabaseClient,
  to: { householdId: string; budgetMonth: string; categoryId: string },
  plan: MoneyPlan
): Promise<{ error: unknown }> {
  return supabase.rpc("add_money", {
    p_household_id: to.householdId,
    p_budget_month: to.budgetMonth,
    p_category_id: to.categoryId,
    p_sources: pickedSources(plan).map(({ id, gives }) => ({
      category_id: id === POOL ? null : id,
      amount: toDecimal(gives),
    })),
  })
}

/**
 * Saves a month's allocations and its target. A `target` of 0 removes it, and null
 * leaves it as it is.
 */
export async function saveBudget(
  supabase: SupabaseClient,
  budget: {
    householdId: string
    budgetMonth: string
    allocations: { categoryId: string; amount: Cents }[]
    target: Cents | null
  }
): Promise<{ error: unknown }> {
  const { target } = budget
  return supabase.rpc("save_budget", {
    p_household_id: budget.householdId,
    p_budget_month: budget.budgetMonth,
    p_allocations: budget.allocations.map(({ categoryId, amount }) => ({
      category_id: categoryId,
      amount: toDecimal(amount),
    })),
    p_clear_target: target === 0,
    ...(target && { p_target_amount: toDecimal(target) }),
  })
}

export interface ExpenseToSave {
  householdId: string
  parts: ExpensePart[]
  currency: string
  baseCurrency: string
  exchangeRate: number
  date: string
  isCash: boolean
  description: string
  /** The rows being edited, in the order of the parts. Empty for a new expense. */
  replaces: string[]
}

export async function saveExpense(
  supabase: SupabaseClient,
  expense: ExpenseToSave
): Promise<{ data: Expense[] | null; error: unknown }> {
  return supabase.rpc("save_expense", {
    p_household_id: expense.householdId,
    p_expense_date: expense.date,
    p_is_cash: expense.isCash,
    p_currency: expense.currency,
    p_converted_currency: expense.baseCurrency,
    p_exchange_rate: expense.exchangeRate,
    p_parts: expense.parts.map((part) => ({
      category_id: part.categoryId,
      amount: toDecimal(part.amount),
      converted_amount: toDecimal(part.converted),
    })),
    p_expense_ids: expense.replaces,
    p_description: expense.description || undefined,
  })
}

/** Deletes an expense, of a split both halves. Gives the ids it found: none when it was gone already. */
export async function deleteExpense(
  supabase: SupabaseClient,
  expense: Expense
): Promise<{ data: string[] | null; error: unknown }> {
  const rows = supabase.from("expenses").delete()
  const { data, error } = await (expense.split_group_id
    ? rows.eq("split_group_id", expense.split_group_id)
    : rows.eq("id", expense.id)
  ).select("id")
  return { data: data && data.map((row) => row.id as string), error }
}

/** Stores the order in which every screen lists the categories. */
export async function orderCategories(
  supabase: SupabaseClient,
  categoryIds: string[]
): Promise<{ error: unknown }> {
  return supabase.rpc("order_categories", { p_category_ids: categoryIds })
}
