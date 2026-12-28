"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { fetchBudgetRows, saveExpense } from "@/lib/client/data"
import { useToday } from "@/lib/contexts/today-context"
import { useCurrencies, useUser } from "@/lib/contexts/user-context"
import { fetchConversionRate, noRateMessage } from "@/lib/currency"
import { monthPrefix } from "@/lib/date-utils"
import { getErrorMessage } from "@/lib/error-handler"
import { impactOn, type CategoryImpact } from "@/lib/expense-impact"
import { capAfterPicking, planExpense, type OpenedExpense } from "@/lib/expense-plan"
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value"
import { convert, ZERO, type Cents } from "@/lib/money"
import { createClient } from "@/lib/supabase"
import { getStorageKeys, type BudgetSummary, type Category, type Expense } from "@/lib/types"
import { expenseSchema } from "@/lib/validations"

interface Draft {
  amount: Cents
  currency: string
  categoryId: string
  /** Whether an allowance pays what is above the category's cap. */
  applyCap: boolean
  /** The allowance picked for that, now or for the last split. */
  overflowCategoryId: string | null
  /** Null until one is picked: then it is today's, also when that changes. */
  date: string | null
  isCash: boolean
  description: string
}

/** What saving would do to a category. The amounts are null until they are loaded. */
interface Effect {
  categoryId: string
  /** Empty until it is known, for a category that was deactivated since. */
  name: string
  icon: string
  amounts: CategoryImpact | null
}

export interface ExpenseDraft {
  draft: Draft & { date: string }
  change: (change: Partial<Omit<Draft, "applyCap" | "overflowCategoryId">>) => void
  /** The amount in the base currency. Null when it was entered in it, or there is no rate yet. */
  converted: Cents | null
  /** What saving does to the picked category. Null while none is picked. */
  effect: Effect | null
  /** Set when the amount is above the category's cap, and an allowance can pay the rest. */
  overflow: {
    amount: Cents
    /** The allowance that pays. Null when the person chose none: the category pays it all. */
    paidBy: Effect | null
    allowances: Category[]
    /** Picks who pays. Picking who already pays leaves it to nobody. */
    pick: (categoryId: string) => void
  } | null
  canSave: boolean
  save: () => Promise<void>
  /** Shows for a moment after saving; for good when an opened expense stays on screen for a notice. */
  status: "editing" | "saving" | "saved"
  error: string
  /** It was saved, but there is something to know about it. */
  notice: string
}

interface ExpenseDraftOptions {
  /** The active ones, in the household's order. */
  categories: Category[]
  /** The expense to edit. Without one, each save starts a new expense. */
  opened?: OpenedExpense
  /** Changes when the amounts spent may have: loads them again. */
  refreshSignal?: number
  /** `goneIds`: rows that no longer exist, when a split became one expense. */
  onSaved: (saved: Expense[], result: { goneIds: string[]; hasNotice: boolean }) => void
}

/**
 * An expense being entered or edited: its fields, the exchange rate, what saving
 * would do to the budget, and the save itself. The form on the page and the edit
 * sheet both use it, so an expense follows the same rules in both.
 */
export function useExpenseDraft({ categories, opened, refreshSignal = 0, onSaved }: ExpenseDraftOptions): ExpenseDraft {
  const { user } = useUser()
  const { baseCurrency, secondaryCurrency } = useCurrencies()
  const today = useToday()

  const [fields, setDraft] = useState<Draft>(() => {
    const first = opened?.rows[0]
    return {
      amount: ZERO,
      currency: baseCurrency,
      categoryId: "",
      applyCap: true,
      overflowCategoryId: null,
      ...opened?.entry,
      date: first?.expense_date ?? null,
      isCash: first?.is_cash ?? false,
      // An older one can have line breaks, which the field would drop without a trace.
      description: (first?.description ?? "").replace(/\s*\n\s*/g, " "),
    }
  })
  const [status, setStatus] = useState<ExpenseDraft["status"]>("editing")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  // Not kept from the first render: while hydrating, today is the server's, which
  // can be another day than the person's.
  const draft = { ...fields, date: fields.date ?? today }
  const { currency, date } = draft

  function change(changed: Partial<Draft>) {
    setDraft((now) => {
      const { categoryId } = changed
      const isOther = categoryId !== undefined && categoryId !== now.categoryId
      // A choice against the cap was about the category it was made for.
      const applyCap = isOther ? !opened || capAfterPicking(categoryId, opened) : now.applyCap
      return { ...now, applyCap, ...changed }
    })
  }

  // Start with what was used last. After mount and not during render: the server
  // can't read localStorage, so the first client render would not match its HTML.
  useEffect(() => {
    if (!user) return
    const last = readLastUsed(user.householdId)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only after mount, see above
    setDraft((now) => ({
      ...now,
      overflowCategoryId: now.overflowCategoryId ?? last.overflow,
      ...(!opened && {
        categoryId: categories.some((c) => c.id === last.category) ? last.category! : "",
        // A household can change its currencies.
        currency: last.currency === secondaryCurrency ? secondaryCurrency : baseCurrency,
      }),
    }))
  }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  // The stored rate holds until the currency or date changes. Looking it up for any
  // edit could replace a correct rate by an estimate, whenever the source is down.
  const stored = opened?.rows[0]
  const isStoredRate = stored !== undefined && stored.currency === currency && stored.expense_date === date
  const knownRate = isStoredRate ? Number(stored.exchange_rate) : currency === baseCurrency ? 1 : null
  const rateKey = `${currency}:${date}`
  const [fetched, setFetched] = useState<{ key: string; rate: number } | null>(null)
  useEffect(() => {
    if (knownRate !== null) return
    let cancelled = false
    fetchConversionRate(currency, baseCurrency, date).then((found) => {
      if (!cancelled && found) setFetched({ key: rateKey, rate: found.rate })
    })
    return () => { cancelled = true }
  }, [knownRate, currency, baseCurrency, date, rateKey])
  // Null while it is loading, or when there is none: no split and no amounts then,
  // rather than ones at a wrong rate.
  const rate = knownRate ?? (fetched?.key === rateKey ? fetched.rate : null)

  const plan = planExpense(draft, rate, categories, opened)

  const budgetMonth = `${monthPrefix(date)}-01`
  const rows = useBudgetRows(budgetMonth, useDebouncedValue(refreshSignal, 500))
  const effectOn = (categoryId: string | null): Effect | null => {
    if (!categoryId) return null
    const amounts = rows && impactOn(categoryId, plan, { budgetMonth, today, rows, categories }, opened)
    const { name, icon } = categories.find((c) => c.id === categoryId) ?? amounts?.before ?? { name: "", icon: "" }
    return { categoryId, name, icon, amounts }
  }

  const allowances = useMemo(() => categories.filter((c) => c.exclude_from_budget_total), [categories])

  async function save() {
    const checked = expenseSchema.safeParse(draft)
    if (!checked.success) return setError(checked.error.issues[0].message)
    if (!user) return setError("You must be signed in to save an expense")

    setStatus("saving")
    setError("")
    setNotice("")
    const fail = (message: string) => {
      setError(message)
      setStatus("editing")
    }
    try {
      // The preview's rate may still be loading.
      const found = isStoredRate
        ? { rate: Number(stored.exchange_rate), isFallback: false }
        : await fetchConversionRate(currency, baseCurrency, date)
      if (!found) return fail(noRateMessage(currency, baseCurrency))

      const { parts } = planExpense(draft, found.rate, categories, opened)
      const replaces = opened?.rows.map((row) => row.id) ?? []
      const { data: saved, error: failed } = await saveExpense(createClient(), {
        householdId: user.householdId,
        parts,
        currency,
        baseCurrency,
        exchangeRate: found.rate,
        date,
        isCash: draft.isCash,
        description: draft.description.trim(),
        replaces,
      })
      if (failed || !saved) return fail(getErrorMessage(failed))

      const overflowId = parts[1]?.categoryId
      rememberLastUsed(user.householdId, {
        // A deactivated allowance would replace a preference that works.
        overflow: allowances.some((c) => c.id === overflowId) ? overflowId : undefined,
        ...(!opened && { category: draft.categoryId, currency }),
      })
      if (found.isFallback) setNotice("Saved with an approximate exchange rate: the real one is unavailable")
      setStatus("saved")
      // Category, currency and date often stay the same for the next one.
      if (!opened) setDraft((now) => ({ ...now, amount: ZERO, description: "", applyCap: true }))
      onSaved(saved, { goneIds: replaces.slice(parts.length), hasNotice: found.isFallback })
    } catch (failed) {
      fail(getErrorMessage(failed))
    }
  }

  // "Saved" makes place for the next expense. An opened one is done: saving what the
  // form still holds again would split it twice.
  const isEdit = opened !== undefined
  useEffect(() => {
    if (status !== "saved" || isEdit) return
    const timer = setTimeout(() => setStatus("editing"), 1500)
    return () => clearTimeout(timer)
  }, [status, isEdit])

  return {
    draft,
    change,
    converted: currency === baseCurrency || rate === null ? null : convert(draft.amount, rate),
    effect: effectOn(draft.categoryId),
    overflow: plan.overflow === null ? null : {
      amount: plan.overflow,
      paidBy: draft.applyCap ? effectOn(plan.overflowCategoryId) : null,
      allowances,
      pick: (categoryId) =>
        change({
          overflowCategoryId: categoryId,
          applyCap: !(draft.applyCap && plan.overflowCategoryId === categoryId),
        }),
    },
    canSave: status === "editing" && draft.amount > 0 && draft.categoryId !== "",
    save,
    status,
    error,
    notice,
  }
}

/** The month's budget rows. The last ones stay until the newer are in, unless they are of another month. */
function useBudgetRows(budgetMonth: string, refresh: number): BudgetSummary[] | null {
  const { user } = useUser()
  const householdId = user?.householdId
  const [loaded, setLoaded] = useState<{ month: string; rows: BudgetSummary[] } | null>(null)
  const newest = useRef(0)

  useEffect(() => {
    if (!householdId) return
    const request = ++newest.current
    fetchBudgetRows(createClient(), householdId, budgetMonth).then(({ data, error }) => {
      if (request !== newest.current) return
      if (data) setLoaded({ month: budgetMonth, rows: data })
      else console.error("Failed to load the budget:", error)
    })
  }, [householdId, budgetMonth, refresh])

  return loaded?.month === budgetMonth ? loaded.rows : null
}

interface LastUsed {
  category: string | null
  currency: string | null
  overflow: string | null
}

function readLastUsed(householdId: string): LastUsed {
  const keys = getStorageKeys(householdId)
  try {
    return {
      category: localStorage.getItem(keys.LAST_CATEGORY),
      currency: localStorage.getItem(keys.LAST_CURRENCY),
      overflow: localStorage.getItem(keys.LAST_OVERFLOW),
    }
  } catch {
    return { category: null, currency: null, overflow: null } // no localStorage, as in some private windows
  }
}

function rememberLastUsed(householdId: string, used: Partial<LastUsed>) {
  const keys = getStorageKeys(householdId)
  try {
    if (used.category) localStorage.setItem(keys.LAST_CATEGORY, used.category)
    if (used.currency) localStorage.setItem(keys.LAST_CURRENCY, used.currency)
    if (used.overflow) localStorage.setItem(keys.LAST_OVERFLOW, used.overflow)
  } catch {
    // It only saves a tap next time.
  }
}
