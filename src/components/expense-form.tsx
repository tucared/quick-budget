"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Check } from "lucide-react"
import { format, startOfMonth } from "date-fns"
import { createClient } from "@/lib/supabase"
import { expenseSchema } from "@/lib/validations"
import { getStorageKeys, type Category, type Expense, type BudgetSummary } from "@/lib/types"
import { fetchConversionRate, noRateMessage } from "@/lib/currency"
import { getErrorMessage } from "@/lib/error-handler"
import { withoutSpending } from "@/lib/budget-utils"
import { capAfterPicking, openExpense, planExpense } from "@/lib/expense-plan"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { CategoryTileSelector, buildCategoryOptions } from "@/components/category-tile-selector"
import { AmountInputWithCurrency, type AmountInputHandle } from "@/components/amount-input-with-currency"
import { DatePicker } from "@/components/ui/date-picker"
import { useToday } from "@/lib/contexts/today-context"
import { useUser } from "@/lib/contexts/user-context"
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value"
import { useMonthBudgets } from "@/lib/hooks/use-month-budgets"
import { useSaveError } from "@/lib/hooks/use-save-error"
import { ViewFooter } from "@/components/view-footer"
import { PrototypeForm, useVariant, type FormPieces } from "@/components/expense-form-prototype"

// Settles while typing. Nothing shows at once: after a save, the budget already has
// the amount, which would count twice meanwhile.
function useBarAmount(amount: number) {
  const settled = useDebouncedValue(amount, 300)
  return amount === 0 ? 0 : settled
}

interface ExpenseFormProps {
  categories: Category[]
  /** What the form wrote. */
  onSaved: (rows: Expense[]) => void
  /** Absent for a new expense. */
  editing?: {
    /** The stored rows of the expense, both of a split, as `wholeExpense` gives them. */
    rows: Expense[]
    onDeleted: (ids: string[]) => void
    /** The person is finished with this expense. */
    onDone: () => void
  }
  /** The categories on the tiles. Without it, the first ones. */
  topCategoryIds?: string[]
  /** The server's current month, so the first bar needs no request. */
  initialBudgets?: { month: string; rows: BudgetSummary[] } | null
  /**
   * Monotonic counter bumped by the parent on external expense changes
   * (partner inserts, deletes, etc.). Triggers a refresh of the inline
   * budget preview without opening a second realtime channel here.
   */
  externalRefreshSignal?: number
}

/**
 * The form of an expense, new or opened to edit. A new one starts from the last
 * category and currency, and is emptied for the next one once saved.
 */
export function ExpenseForm({ categories: currentCategories, onSaved, editing, topCategoryIds, initialBudgets = null, externalRefreshSignal }: ExpenseFormProps) {
  const { user } = useUser()
  // PROTOTYPE: the layout of a new expense. An opened one keeps today's.
  const asked = useVariant()
  const variant = editing ? "now" : asked
  // The household's accounting + secondary currency drive the form's currency
  // toggle, conversion target, and all displayed amounts. Default to EUR/BRL
  // without a user.
  const baseCurrency = user?.baseCurrency ?? "EUR"
  const secondaryCurrency = user?.secondaryCurrency ?? "BRL"
  // Kept from the first render: a refresh must not reorder the tiles, or remove
  // the picked one, while the form is being filled in.
  const [categories] = useState(currentCategories)
  const [tileIds] = useState(() => topCategoryIds ?? currentCategories.slice(0, 7).map((c) => c.id))
  // The expense as it was on opening. Kept from the first render, so that the
  // halves never swap, and "unchanged" always means since then.
  const [opened] = useState(() => (editing ? openExpense(editing.rows, currentCategories) : undefined))
  const openedRow = opened?.rows[0]
  const householdId = openedRow?.household_id ?? user?.householdId
  const storageKeys = useMemo(
    () => (householdId ? getStorageKeys(householdId) : null),
    [householdId]
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useSaveError()
  // Non-blocking notice shown after a save that had to use a static fallback
  // exchange rate (rate API down). The expense is still saved; the stored
  // rate is approximate, so the user shouldn't find out by accident later.
  const [rateWarning, setRateWarning] = useState("")
  const [showSuccess, setShowSuccess] = useState(false)
  const [budgetRefreshTick, setBudgetRefreshTick] = useState(0)
  // The parent's signal is another change to an expense, such as a partner's. It
  // owns the realtime subscription, so this doesn't open a second channel.
  const debouncedBudgetRefreshTick = useDebouncedValue(budgetRefreshTick + (externalRefreshSignal ?? 0), 500)

  // Cents-first input state (POS-style: digits fill from the right)
  const [centsRaw, setCentsRaw] = useState(() => Math.round((opened?.entry.amount ?? 0) * 100))
  const amount = centsRaw > 0 ? centsRaw / 100 : NaN

  // Cap-with-overflow toggle. The cap amount comes from the selected
  // category's `cap_amount`; this boolean is just "apply the cap or not".
  // A new expense starts ON, and an opened one as it was stored: a split stays
  // split, a single row stays single until the box is ticked. Picking a category
  // sets it again (render-time reset below), so a stale OFF state from a
  // different category doesn't carry across. Persists across amount changes within the same
  // category — once the user flips OFF, that intent sticks until they pick a
  // different category.
  const [applyCap, setApplyCap] = useState(opened?.entry.applyCap ?? true)
  const [prevCapCategory, setPrevCapCategory] = useState(opened?.entry.categoryId ?? "")
  // The allowance the overflow portion lands in when the cap toggle is ON.
  // Initialised from the overflow row of an opened split, or from the last pick
  // stored in localStorage; falls back to the first allowance at render time. Sticky across category changes and
  // submits — the user explicitly picks via pill buttons when they want a
  // different target.
  const [selectedOverflowId, setSelectedOverflowId] = useState<string | null>(() => {
    if (opened?.entry.overflowCategoryId) return opened.entry.overflowCategoryId
    if (typeof window === "undefined" || !householdId) return null
    try {
      return localStorage.getItem(getStorageKeys(householdId).LAST_OVERFLOW)
    } catch {
      return null
    }
  })

  // Ref for the amount input — used to refocus after currency toggles
  const amountInputRef = useRef<AmountInputHandle | null>(null)

  // Ref for the description textarea
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null)

  // Ref to store success state timer for cleanup
  const successTimerRef = useRef<NodeJS.Timeout | null>(null)

  // Form state (replaces React Hook Form)
  const [categoryId, setCategoryId] = useState(opened?.entry.categoryId ?? "")
  const [currency, setCurrency] = useState(opened?.entry.currency ?? baseCurrency)
  const [isCash, setIsCash] = useState(openedRow?.is_cash ?? false)
  // Null is today, whichever day that becomes.
  const today = useToday()
  const [pickedDate, setPickedDate] = useState(openedRow?.expense_date ?? null)
  const expenseDate = pickedDate ?? today
  const [description, setDescription] = useState(openedRow?.description ?? "")
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  // An opened expense's stored rate holds until its currency or date changes, so
  // that editing other fields can't replace a correct rate with a static fallback.
  const storedRate =
    openedRow && currency === openedRow.currency && expenseDate === openedRow.expense_date
      ? Number(openedRow.exchange_rate)
      : null
  // The base currency's rate is 1. Any other is fetched.
  const needsRate = storedRate === null && currency !== baseCurrency
  const rateKey = `${currency}:${expenseDate}`
  const [fetchedRate, setFetchedRate] = useState<{ key: string; rate: number } | null>(null)
  // `null` means loading or no rate: the preview then shows no split and no
  // amounts, rather than nonsensical math (e.g., 60 BRL treated as 60 GBP).
  const previewExchangeRate =
    storedRate ?? (!needsRate ? 1 : fetchedRate?.key === rateKey ? fetchedRate.rate : null)

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === categoryId) ?? null,
    [categories, categoryId],
  )

  // Allowance categories in the household — used to render the per-log
  // override switch when the cap toggle is on.
  const allowanceCategories = useMemo(
    () => categories.filter((c) => c.exclude_from_budget_total),
    [categories],
  )

  // Render-time reset of the cap toggle when the category changes — React's
  // recommended pattern for derived state. The overflow allowance pick is
  // sticky across category changes (it's a user preference, not a per-
  // category default).
  if (categoryId !== prevCapCategory) {
    setPrevCapCategory(categoryId)
    setApplyCap(opened ? capAfterPicking(categoryId, opened) : true)
  }

  // Without a rate yet (another currency, mid-fetch) there is no plan, so the
  // UI doesn't show misleading preview math.
  const entry = { amount, currency, categoryId, applyCap, overflowCategoryId: selectedOverflowId }
  const plan = planExpense(entry, previewExchangeRate, categories, opened)
  const isSplit = plan.parts.length === 2
  const effectiveOverflowCategoryId = plan.overflowCategoryId
  const effectiveOverflowCategoryObj = useMemo(
    () => allowanceCategories.find((c) => c.id === effectiveOverflowCategoryId) ?? null,
    [allowanceCategories, effectiveOverflowCategoryId],
  )

  // What each bar adds to its category, in the base currency.
  const debouncedPrimaryAmount = useBarAmount(plan.parts[0]?.converted_amount ?? 0)
  const debouncedOverflowAmount = useBarAmount(plan.parts[1]?.converted_amount ?? 0)

  // The bars' budgets. Loaded again after a save or another change, and on
  // picking a category, for a budget changed meanwhile.
  const budgetMonth = format(startOfMonth(new Date(expenseDate + 'T00:00:00')), 'yyyy-MM-dd')
  const { budgets: monthBudgets, addExpenses } = useMonthBudgets(
    householdId,
    budgetMonth,
    initialBudgets,
    initialBudgets,
    categoryId,
    debouncedBudgetRefreshTick,
  )
  // An opened expense is already counted in its month's budgets. Take it out, so
  // that the bar doesn't count it twice.
  const budgetOf = (id: string | null) => {
    const budget = monthBudgets?.find((b) => b.category_id === id)
    return budget ? withoutSpending(budget, opened?.rows ?? []) : null
  }
  const loadingBudget = monthBudgets === undefined

  // Helper functions for tracking usage recency (timestamp-based)
  const getUsageMap = (key: string): Record<string, number> => {
    try {
      const stored = localStorage.getItem(key)
      return stored ? JSON.parse(stored) : {}
    } catch {
      return {}
    }
  }

  const recordUsage = (key: string, id: string) => {
    try {
      const usageMap = getUsageMap(key)
      usageMap[id] = Date.now() // Store timestamp of last use
      localStorage.setItem(key, JSON.stringify(usageMap))
    } catch {
      // localStorage might be disabled
    }
  }

  const getCategoryOptions = () =>
    buildCategoryOptions(
      categories,
      storageKeys ? getUsageMap(storageKeys.CATEGORY_USAGE) : {}
    )

  // Restore the last category and currency (namespaced by household). After
  // mount and not during render: the server can't read localStorage, so the
  // first client render would not match its HTML.
  useEffect(() => {
    if (opened || !user?.householdId) return

    try {
      const keys = getStorageKeys(user.householdId)
      const lastCategory = localStorage.getItem(keys.LAST_CATEGORY)
      const lastCurrency = localStorage.getItem(keys.LAST_CURRENCY)

      if (lastCategory) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- only after mount, see above
        setCategoryId(lastCategory)
      }

      // Only restore a stored currency if it's still one of this
      // household's two options — a household that changed its currencies
      // (or a shared browser) could otherwise restore a now-invalid code.
      if (lastCurrency === baseCurrency || lastCurrency === secondaryCurrency) {
        setCurrency(lastCurrency)
      } else {
        setCurrency(baseCurrency)
      }
    } catch (_err) {
      // localStorage might be disabled (incognito mode, etc.)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  useEffect(() => {
    if (!needsRate) return
    let cancelled = false
    fetchConversionRate(currency, baseCurrency, expenseDate).then((fetched) => {
      if (!cancelled && fetched) setFetchedRate({ key: rateKey, rate: fetched.rate })
    })
    return () => { cancelled = true }
  }, [needsRate, currency, baseCurrency, expenseDate, rateKey])

  // Cleanup success state timer on unmount
  useEffect(() => {
    return () => {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current)
      }
    }
  }, [])

  const onSubmit = async () => {
    // Enter can submit while a save is under way, and after an edit that stays
    // open on its notice. Its rows are out of date then.
    if (loading || (editing && rateWarning)) return

    setError("")
    setRateWarning("")
    setFormErrors({})

    // Validate with Zod
    const result = expenseSchema.safeParse({
      amount,
      category_id: categoryId,
      currency,
      is_cash: isCash,
      expense_date: expenseDate,
      description: description || undefined,
    })

    if (!result.success) {
      const fieldErrors: Record<string, string> = {}
      for (const issue of result.error.issues) {
        const key = issue.path[0] as string
        if (!fieldErrors[key]) fieldErrors[key] = issue.message
      }
      setFormErrors(fieldErrors)
      return
    }

    const data = result.data

    // PROTOTYPE: a new expense is not saved. Show what a save looks like.
    if (!editing) {
      setShowSuccess(true)
      if (successTimerRef.current) clearTimeout(successTimerRef.current)
      successTimerRef.current = setTimeout(() => setShowSuccess(false), 1500)
      setCentsRaw(0)
      setDescription("")
      setApplyCap(true)
      // On a phone, focusing would bring the keyboard back. Leave it closed.
      if (variant === "now" || window.matchMedia("(pointer: fine)").matches) amountInputRef.current?.focus()
      return
    }

    setLoading(true)

    if (!householdId) {
      setError("You must be logged in to save expenses")
      setLoading(false)
      return
    }

    try {
      const supabase = createClient()

      // Convert into the household's base currency for consistent tracking.
      const cur = data.currency || baseCurrency

      let exchangeRate = storedRate
      let usedFallbackRate = false
      if (exchangeRate === null) {
        const fetched = await fetchConversionRate(cur, baseCurrency, data.expense_date)
        if (!fetched) {
          setError(noRateMessage(cur, baseCurrency))
          setLoading(false)
          return
        }
        exchangeRate = fetched.rate
        usedFallbackRate = fetched.isFallback
      }

      // Planned again with the authoritative rate: the preview's may still be
      // loading.
      const { parts } = planExpense(entry, exchangeRate, categories, opened)
      const { data: saved, error: saveError } = await supabase.rpc("save_expense", {
        p_household_id: householdId,
        p_expense_date: data.expense_date,
        p_is_cash: data.is_cash,
        p_currency: cur,
        p_converted_currency: baseCurrency,
        p_exchange_rate: exchangeRate,
        p_parts: parts,
        p_expense_ids: opened?.rows.map((row) => row.id),
        p_description: data.description || undefined,
      })
      if (saveError) {
        setError(getErrorMessage(saveError))
        setLoading(false)
        return
      }
      onSaved(saved)

      // Remember the chosen allowance for the next split entry, unless this split
      // stays in a deactivated one: that would replace a preference that works.
      if (storageKeys && allowanceCategories.some((c) => c.id === parts[1]?.category_id)) {
        try {
          localStorage.setItem(storageKeys.LAST_OVERFLOW, parts[1].category_id)
        } catch {
          // localStorage might be disabled
        }
      }

      const fallbackNotice = "Saved with an approximate exchange rate — live rate unavailable"

      if (editing && opened) {
        if (opened.rows.length === 2 && parts.length === 1) editing.onDeleted([opened.rows[1].id])
        setLoading(false)
        // With an approximate rate, stay, so that the notice is seen.
        if (usedFallbackRate) setRateWarning(fallbackNotice)
        else editing.onDone()
        return
      }

      // In the same render as the amount is cleared, so the bar stays where it is.
      addExpenses(saved, categories)

      // Save defaults to localStorage and track usage (namespaced by household)
      try {
        if (storageKeys) {
          localStorage.setItem(storageKeys.LAST_CATEGORY, data.category_id)
          if (data.currency) {
            localStorage.setItem(storageKeys.LAST_CURRENCY, data.currency)
          }
          // Track usage frequency
          recordUsage(storageKeys.CATEGORY_USAGE, data.category_id)
        }
      } catch (_err) {
        // localStorage might be disabled, silently fail
        // This is not critical for functionality
      }

      // Refresh budget status for the same category
      setBudgetRefreshTick((t) => t + 1)

      if (usedFallbackRate) {
        setRateWarning(fallbackNotice)
      }

      // Show success state in button
      setShowSuccess(true)
      // Clear any existing timer before setting a new one
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current)
      }
      successTimerRef.current = setTimeout(() => setShowSuccess(false), 1500)

      // Reset form but keep category, currency, and date
      setCentsRaw(0)
      setDescription("")
      // Re-arm the cap toggle for the next entry. The overflow allowance pick
      // is intentionally sticky — the user already chose it consciously and
      // would expect the same target on the next split.
      setApplyCap(true)

      // Focus on amount input for next entry
      if (amountInputRef.current) {
        amountInputRef.current.focus()
        amountInputRef.current.select()
      }

      setLoading(false)
    } catch (err) {
      setError(getErrorMessage(err))
      setLoading(false)
    }
  }

  const pieces: FormPieces = {
    notices: (
    <>
      {error && (
        <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
          {error}
        </div>
      )}

      {rateWarning && (
        <div className="px-2.5 py-2 bg-[hsl(36,40%,94%)] border border-[hsl(36,30%,78%)] rounded-md text-xs text-[hsl(24,85%,42%)]">
          {rateWarning}
        </div>
      )}
    </>
  ),
    amount: (
    <>
      {/* Amount - hero cents-first input with inline currency toggle */}
      <div>
        <AmountInputWithCurrency
          ref={amountInputRef}
          centsRaw={centsRaw}
          onCentsChange={setCentsRaw}
          currency={currency}
          onCurrencyChange={setCurrency}
          baseCurrency={baseCurrency}
          secondaryCurrency={secondaryCurrency}
          error={!!formErrors.amount}
          autoFocus={!editing}
          onEnter={() => descriptionRef.current?.focus()}
        />
        {formErrors.amount && (
          <p className="text-sm text-destructive mt-1">{formErrors.amount}</p>
        )}
      </div>
    </>
  ),
    categories: (oneRow) => (
    <>
      <div aria-label="Category">
        <CategoryTileSelector
          categories={categories}
          topCategoryIds={tileIds}
          value={categoryId}
          onValueChange={(value) => setCategoryId(value)}
          allOptions={getCategoryOptions()}
          oneRow={oneRow}
        />
        {formErrors.category_id && (
          <p className="text-sm text-destructive mt-1.5">
            {formErrors.category_id}
          </p>
        )}
      </div>
    </>
  ),
    budgets: (
    <>
        {/* Budget status preview - compact, labelled bar(s) sit directly under
            the category tiles for immediate feedback. When the amount exceeds a
            category's cap, an explicit labelled control between the bars lets
            the user pick where the overflow goes (or skip the cap). The top gap
            lives inside the collapsing region (pt-2) so it animates away and the
            collapsed block adds no height — keeping the form's gaps uniform. */}
        <div
          className="grid transition-[grid-template-rows] duration-200 ease-out"
          style={{ gridTemplateRows: categoryId ? '1fr' : '0fr' }}
        >
          <div className="overflow-hidden">
            <div className="space-y-2 pt-2">
            {categoryId && (
              <>
                {/* Category bar. When the amount exceeds the cap, an inline
                    "Cap" checkbox (styled like the Cash checkbox) toggles the
                    split; the (€) fraction shows the capped slice. */}
                <CategoryBudgetCard
                  budget={budgetOf(categoryId)}
                  compact
                  showFraction={isSplit}
                  categoryName={selectedCategoryObj?.name}
                  categoryIcon={selectedCategoryObj?.icon}
                  trailing={
                    plan.canSplit ? (
                      <label className="flex items-center gap-1 text-xs text-muted-foreground cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={applyCap}
                          onChange={(e) => setApplyCap(e.target.checked)}
                          className="h-4 w-4 rounded border-input accent-primary"
                        />
                        Cap
                      </label>
                    ) : undefined
                  }
                  additionalAmount={debouncedPrimaryAmount}
                  loading={loadingBudget}
                  baseCurrency={baseCurrency}
                />
                {/* Overflow allowance bar. The person buttons on this line pick
                    which allowance the overflow lands in (when >1 exists); the
                    (€) fraction shows the overflow slice. */}
                {isSplit && (
                  <CategoryBudgetCard
                    budget={budgetOf(effectiveOverflowCategoryId)}
                    loading={loadingBudget}
                    compact
                    showFraction
                    categoryName={effectiveOverflowCategoryObj?.name}
                    categoryIcon={effectiveOverflowCategoryObj?.icon}
                    trailing={
                      allowanceCategories.some((a) => a.id !== effectiveOverflowCategoryId) ? (
                        <div className="flex gap-1">
                          {allowanceCategories.map((a) => {
                            const active = a.id === effectiveOverflowCategoryId
                            return (
                              <button
                                type="button"
                                key={a.id}
                                onClick={() => setSelectedOverflowId(a.id)}
                                className={`h-6 w-6 rounded text-sm border flex items-center justify-center transition-colors ${
                                  active
                                    ? "bg-primary text-primary-foreground border-primary"
                                    : "bg-background border-border hover:border-foreground"
                                }`}
                                aria-label={`Send overflow to ${a.name}`}
                                aria-pressed={active}
                              >
                                {a.icon}
                              </button>
                            )
                          })}
                        </div>
                      ) : undefined
                    }
                    additionalAmount={debouncedOverflowAmount}
                    baseCurrency={baseCurrency}
                  />
                )}
              </>
            )}
            </div>
          </div>
        </div>
    </>
  ),
    description: (
    <>
      {/* Description (optional) */}
      <div>
        <Textarea
          ref={descriptionRef}
          placeholder="Expense description"
          rows={1}
          className="min-h-0 resize-none overflow-hidden"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          // PROTOTYPE: Enter closes the keyboard, instead of a new line.
          enterKeyHint={variant === "now" ? undefined : "done"}
          onKeyDown={(e) => {
            if (variant === "now" || e.key !== "Enter") return
            e.preventDefault()
            e.currentTarget.blur()
          }}
          onInput={(e) => {
            const el = e.currentTarget
            el.style.height = "auto"
            el.style.height = `${el.scrollHeight}px`
          }}
        />
        {formErrors.description && (
          <p className="text-sm text-destructive">
            {formErrors.description}
          </p>
        )}
      </div>
    </>
  ),
    date: (
    <>
      {/* Date + Cash checkbox inline */}
      <div>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <DatePicker
              value={expenseDate}
              onValueChange={(day) => setPickedDate(day === today && !editing ? null : day)}
              aria-label="Expense date"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isCash}
              onChange={(e) => setIsCash(e.target.checked)}
              className="h-4 w-4 rounded border-input accent-primary"
            />
            Cash
          </label>
        </div>
        {formErrors.expense_date && (
          <p className="text-sm text-destructive mt-1">
            {formErrors.expense_date}
          </p>
        )}
      </div>
    </>
  ),
    save: (
    <>
      {editing ? (
        <ViewFooter>
          {/* Saved, but kept open for the rate notice. This form still holds the
              rows as they were, so a second save would split them again. */}
          <Button className="w-full h-11 text-base font-semibold" onClick={rateWarning ? editing.onDone : onSubmit} disabled={loading}>
            {rateWarning ? "Done" : loading ? "Saving…" : "Save changes"}
          </Button>
        </ViewFooter>
      ) : (
        <>
          {/* Submit Button - Large touch target for mobile */}
          <Button
            type="button"
            onClick={onSubmit}
            className="w-full h-11 text-base font-semibold transition-colors"
            disabled={loading || showSuccess}
          >
            {showSuccess ? (
              <span className="flex items-center gap-2">
                <Check className="h-5 w-5" />
                Saved!
              </span>
            ) : loading ? (
              "Saving..."
            ) : (
              "Save Expense"
            )}
          </Button>
          <div aria-live="polite" className="sr-only">
            {showSuccess ? "Expense saved successfully" : ""}
          </div>
        </>
      )}
    </>
  ),
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit() }} className="space-y-3">
      <PrototypeForm variant={variant} pieces={pieces} />
    </form>
  )
}
