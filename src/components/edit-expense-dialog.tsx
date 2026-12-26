"use client"

import { useEffect, useMemo, useState } from "react"
import { format, startOfMonth, getDaysInMonth } from "date-fns"
import { createClient } from "@/lib/supabase"
import { expenseSchema } from "@/lib/validations"
import { getStorageKeys, type BudgetSummary, type Category, type Expense } from "@/lib/types"
import { fetchConversionRate } from "@/lib/currency"
import { getErrorMessage } from "@/lib/error-handler"
import { capAfterPicking, openExpense, planExpense } from "@/lib/expense-plan"
import { useUser } from "@/lib/contexts/user-context"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { CategoryBudgetCard } from "@/components/category-budget-card"
import { CategoryTileSelector, buildCategoryOptions } from "@/components/category-tile-selector"
import { AmountInputWithCurrency } from "@/components/amount-input-with-currency"
import { DatePicker } from "@/components/ui/date-picker"
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

interface EditExpenseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * One or two expense rows. A single row means a regular expense; two rows
   * with a shared split_group_id mean a split. The dialog edits the whole
   * group as a unit.
   */
  siblings: Expense[] | null
  categories: Category[]
  onSaved?: (updated: Expense[]) => void
  onDeleted?: (ids: string[]) => void
}

export function EditExpenseDialog({
  open,
  onOpenChange,
  siblings,
  categories,
  onSaved,
  onDeleted,
}: EditExpenseDialogProps) {
  if (!siblings || siblings.length === 0) return null

  const keyParts = siblings.map((s) => s.id + s.updated_at).join("|")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <EditExpenseForm
          key={keyParts}
          siblings={siblings}
          categories={categories}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          onDeleted={onDeleted}
        />
      </DialogContent>
    </Dialog>
  )
}

interface EditExpenseFormProps {
  siblings: Expense[]
  categories: Category[]
  onOpenChange: (open: boolean) => void
  onSaved?: (updated: Expense[]) => void
  onDeleted?: (ids: string[]) => void
}

function EditExpenseForm({
  siblings,
  categories,
  onOpenChange,
  onSaved,
  onDeleted,
}: EditExpenseFormProps) {
  const { user } = useUser()
  const baseCurrency = user?.baseCurrency ?? "EUR"
  const secondaryCurrency = user?.secondaryCurrency ?? "BRL"

  // The expense as it was on opening. Kept from the first render, so that the
  // halves never swap, and "unchanged" always means since then.
  const [opened] = useState(() => openExpense(siblings, categories))
  const [primaryRow] = opened.rows
  const wasSplit = opened.rows.length === 2

  const [centsRaw, setCentsRaw] = useState(() => Math.round(opened.entry.amount * 100))
  const [categoryId, setCategoryId] = useState(opened.entry.categoryId)
  const [currency, setCurrency] = useState(opened.entry.currency)
  const [isCash, setIsCash] = useState(primaryRow.is_cash)
  const [expenseDate, setExpenseDate] = useState(primaryRow.expense_date)
  const [description, setDescription] = useState(primaryRow.description || "")
  // Default the cap toggle to the row's existing split state. A split being
  // edited stays split; a single row stays single unless the user actively
  // flips the toggle ON when it appears (amount > category's configured cap).
  // Picking a category sets it again (render-time reset below).
  const [applyCap, setApplyCap] = useState(opened.entry.applyCap)
  const [prevCapCategory, setPrevCapCategory] = useState(opened.entry.categoryId)
  // The allowance the overflow portion lands in. For an existing split, seeded
  // from the existing overflow row's category. For not-yet-split rows, seeded
  // from the user's last pick in localStorage (falls back to the first
  // allowance at render time). Sticky across category changes.
  const [selectedOverflowId, setSelectedOverflowId] = useState<string | null>(() => {
    if (opened.entry.overflowCategoryId) return opened.entry.overflowCategoryId
    if (typeof window === "undefined") return null
    try {
      return localStorage.getItem(getStorageKeys(primaryRow.household_id).LAST_OVERFLOW)
    } catch {
      return null
    }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  // Non-blocking notice shown when a save had to use a static fallback
  // exchange rate (rate API down). The save still goes through; the dialog
  // stays open so the warning is actually seen.
  const [rateWarning, setRateWarning] = useState("")
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  const amount = centsRaw > 0 ? centsRaw / 100 : NaN

  // The row's stored rate holds until the currency or date changes, the same
  // rule as handleSave. `null` while the new rate loads: no split and no
  // projected amounts, rather than math at the wrong rate.
  const rateInputsChanged =
    currency !== primaryRow.currency || expenseDate !== primaryRow.expense_date
  const rateKey = `${currency}:${expenseDate}`
  const [fetchedRate, setFetchedRate] = useState<{ key: string; rate: number } | null>(null)
  useEffect(() => {
    if (!rateInputsChanged) return
    let cancelled = false
    fetchConversionRate(currency, baseCurrency, expenseDate).then(({ rate }) => {
      if (!cancelled) setFetchedRate({ key: rateKey, rate })
    })
    return () => {
      cancelled = true
    }
  }, [rateInputsChanged, currency, baseCurrency, expenseDate, rateKey])
  const previewExchangeRate: number | null = !rateInputsChanged
    ? Number(primaryRow.exchange_rate) || 1
    : fetchedRate?.key === rateKey
      ? fetchedRate.rate
      : null

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === categoryId) ?? null,
    [categories, categoryId],
  )

  // Allowance categories — used to render the per-log picker switch when the
  // cap toggle is on.
  const allowanceCategories = useMemo(
    () => categories.filter((c) => c.exclude_from_budget_total),
    [categories],
  )

  const entry = { amount, currency, categoryId, applyCap, overflowCategoryId: selectedOverflowId }
  const plan = planExpense(entry, previewExchangeRate, categories, opened)
  const isSplit = plan.parts.length === 2
  const effectiveOverflowCategoryId = plan.overflowCategoryId
  const effectiveOverflowCategoryObj = useMemo(
    () => allowanceCategories.find((c) => c.id === effectiveOverflowCategoryId) ?? null,
    [allowanceCategories, effectiveOverflowCategoryId],
  )

  // What each bar adds to its category, in the base currency. Debounced so the
  // bar animation doesn't jitter while typing — matches the expense form.
  const debouncedPrimaryAmount = useDebouncedValue(plan.parts[0]?.converted_amount ?? 0, 300)
  const debouncedOverflowAmount = useDebouncedValue(plan.parts[1]?.converted_amount ?? 0, 300)

  // Live budget previews for the capped category and the overflow allowance.
  const [primaryBudget, setPrimaryBudget] = useState<BudgetSummary | null>(null)
  const [overflowBudget, setOverflowBudget] = useState<BudgetSummary | null>(null)
  const [loadingBudget, setLoadingBudget] = useState(false)

  const budgetMonth = useMemo(
    () => format(startOfMonth(new Date(expenseDate + "T00:00:00")), "yyyy-MM-dd"),
    [expenseDate],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!categoryId) {
        setPrimaryBudget(null)
        return
      }
      setLoadingBudget(true)
      const supabase = createClient()
      const { data } = await supabase
        .from("budget_summary")
        .select("*")
        .eq("household_id", primaryRow.household_id)
        .eq("category_id", categoryId)
        .eq("budget_month", budgetMonth)
        .maybeSingle()
      if (!cancelled) {
        setPrimaryBudget(data || null)
        setLoadingBudget(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [categoryId, budgetMonth, primaryRow.household_id])

  useEffect(() => {
    if (!isSplit || !effectiveOverflowCategoryId) return
    let cancelled = false
    ;(async () => {
      const supabase = createClient()
      const { data } = await supabase
        .from("budget_summary")
        .select("*")
        .eq("household_id", primaryRow.household_id)
        .eq("category_id", effectiveOverflowCategoryId)
        .eq("budget_month", budgetMonth)
        .maybeSingle()
      if (!cancelled) setOverflowBudget(data || null)
    })()
    return () => {
      cancelled = true
    }
  }, [isSplit, effectiveOverflowCategoryId, budgetMonth, primaryRow.household_id])

  // The expense being edited is already counted in budget_summary. Rebase a
  // fetched bar by removing this expense's own existing base-currency
  // contribution to the category so the preview reflects the edited amount
  // instead of double-counting it. A category or month the original rows never
  // touched (e.g. the user moved this expense here) is returned unchanged.
  const isOriginalMonth = budgetMonth.slice(0, 7) === primaryRow.expense_date.slice(0, 7)
  const originalBaseInCategory = (catId: string | null): number =>
    isOriginalMonth
      ? opened.rows
          .filter((row) => row.category_id === catId)
          .reduce((sum, row) => sum + Number(row.converted_amount), 0)
      : 0
  const rebaseBudget = (
    budget: BudgetSummary | null,
    catId: string | null,
  ): BudgetSummary | null => {
    if (!budget) return null
    const own = originalBaseInCategory(catId)
    if (own === 0) return budget
    return {
      ...budget,
      spent_amount: Number(budget.spent_amount) - own,
      remaining_amount: Number(budget.remaining_amount) + own,
    }
  }

  const rebasedPrimaryBudget = rebaseBudget(primaryBudget, categoryId)
  // Drop the stale overflow snapshot the moment the split is turned off so the
  // bar doesn't flash a "no budget set" placeholder on re-expand.
  const rebasedOverflowBudget = isSplit
    ? rebaseBudget(overflowBudget, effectiveOverflowCategoryId)
    : null

  const isCurrentMonth =
    budgetMonth === format(startOfMonth(new Date()), "yyyy-MM-dd")
  const dayOfMonth = new Date(expenseDate + "T00:00:00").getDate()
  const daysInMonth = getDaysInMonth(new Date(expenseDate + "T00:00:00"))

  // Render-time reset of the cap toggle when the category changes. The
  // overflow allowance pick is sticky — it's a user preference, not a per-
  // category default.
  if (categoryId !== prevCapCategory) {
    setPrevCapCategory(categoryId)
    setApplyCap(capAfterPicking(categoryId, opened))
  }

  const dateAsObject = expenseDate ? new Date(expenseDate + "T00:00:00") : undefined

  const topCategoryIds = useMemo(
    () => categories.slice(0, 7).map((c) => c.id),
    [categories],
  )

  const categoryOptions = useMemo(
    () => buildCategoryOptions(categories),
    [categories],
  )

  const handleSave = async () => {
    setError("")
    setRateWarning("")
    setFormErrors({})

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
    setSaving(true)

    try {
      const cur = data.currency || baseCurrency
      // Re-fetch the rate only when the inputs that determine it changed.
      // Editing unrelated fields (description, category, amount) reuses the
      // row's stored historical rate — an unconditional re-fetch could
      // silently rewrite a correct rate with a static fallback whenever the
      // rate API happens to be down.
      let exchangeRate = Number(primaryRow.exchange_rate) || 1
      let usedFallbackRate = false
      if (rateInputsChanged) {
        const fetched = await fetchConversionRate(cur, baseCurrency, data.expense_date)
        exchangeRate = fetched.rate
        usedFallbackRate = fetched.isFallback
      }
      const supabase = createClient()

      const { parts } = planExpense(entry, exchangeRate, categories, opened)
      const { data: saved, error: saveError } = await supabase.rpc("save_expense", {
        p_household_id: primaryRow.household_id,
        p_expense_date: data.expense_date,
        p_is_cash: data.is_cash,
        p_currency: cur,
        p_converted_currency: baseCurrency,
        p_exchange_rate: exchangeRate,
        p_parts: parts,
        p_expense_ids: opened.rows.map((row) => row.id),
        p_description: data.description || undefined,
      })
      if (saveError) throw saveError
      onSaved?.(saved)
      if (wasSplit && parts.length === 1) onDeleted?.([opened.rows[1].id])

      // Remember the chosen allowance for the next split entry, unless this split
      // stays in a deactivated one: that would replace a preference that works.
      if (allowanceCategories.some((c) => c.id === parts[1]?.category_id)) {
        try {
          localStorage.setItem(
            getStorageKeys(primaryRow.household_id).LAST_OVERFLOW,
            parts[1].category_id,
          )
        } catch {
          // localStorage might be disabled
        }
      }

      setSaving(false)
      if (usedFallbackRate) {
        // The save went through, but with an approximate rate — keep the
        // dialog open so the notice is seen rather than closing silently.
        setRateWarning("Saved with an approximate exchange rate — live rate unavailable")
      } else {
        onOpenChange(false)
      }
    } catch (err) {
      setError(getErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{wasSplit ? "Edit Split Expense" : "Edit Expense"}</DialogTitle>
      </DialogHeader>

      <div className="space-y-4">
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

        {/* Amount with currency toggle */}
        <div>
          <AmountInputWithCurrency
            centsRaw={centsRaw}
            onCentsChange={setCentsRaw}
            currency={currency}
            onCurrencyChange={setCurrency}
            baseCurrency={baseCurrency}
            secondaryCurrency={secondaryCurrency}
            error={!!formErrors.amount}
          />
          {formErrors.amount && (
            <p className="text-sm text-destructive mt-1">{formErrors.amount}</p>
          )}
        </div>

        {/* Category */}
        <div className="space-y-1.5" aria-label="Category">
          <CategoryTileSelector
            categories={categories}
            topCategoryIds={topCategoryIds}
            value={categoryId}
            onValueChange={setCategoryId}
            allOptions={categoryOptions}
          />
          {formErrors.category_id && (
            <p className="text-sm text-destructive">{formErrors.category_id}</p>
          )}
        </div>

        {/* Budget status preview — same inline treatment as the expense form.
            The capped category bar carries the inline "Cap" checkbox (surfaces
            when the amount exceeds the category's cap and there's an allowance
            to overflow into); the overflow allowance bar carries the per-
            allowance icon buttons and the (€) fraction shows each slice. Bars
            are rebased to drop this expense's own existing contribution so the
            preview reflects the edit, not a double-count. */}
        {categoryId && (
          <div className="space-y-2">
            <CategoryBudgetCard
              budget={rebasedPrimaryBudget}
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
              isCurrentMonth={isCurrentMonth}
              dayOfMonth={dayOfMonth}
              daysInMonth={daysInMonth}
              additionalAmount={debouncedPrimaryAmount}
              loading={loadingBudget}
              baseCurrency={baseCurrency}
            />
            {isSplit && (
              <CategoryBudgetCard
                budget={rebasedOverflowBudget}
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
                isCurrentMonth={isCurrentMonth}
                dayOfMonth={dayOfMonth}
                daysInMonth={daysInMonth}
                additionalAmount={debouncedOverflowAmount}
                baseCurrency={baseCurrency}
              />
            )}
          </div>
        )}

        {/* Date + Cash */}
        <div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <DatePicker
                date={dateAsObject}
                onDateChange={(date) => {
                  if (date) {
                    setExpenseDate(format(date, 'yyyy-MM-dd'))
                  }
                }}
                placeholder="Select expense date"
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
            <p className="text-sm text-destructive mt-1">{formErrors.expense_date}</p>
          )}
        </div>

        {/* Description */}
        <div>
          <Textarea
            placeholder="Expense description"
            rows={1}
            className="min-h-0 resize-none overflow-hidden"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onInput={(e) => {
              const el = e.currentTarget
              el.style.height = "auto"
              el.style.height = `${el.scrollHeight}px`
            }}
          />
          {formErrors.description && (
            <p className="text-sm text-destructive">{formErrors.description}</p>
          )}
        </div>
      </div>

      <DialogFooter>
        {/* Saved, but kept open for the rate notice. This form still holds the
            rows as they were, so a second save would split them again. */}
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          {rateWarning ? "Close" : "Cancel"}
        </Button>
        {!rateWarning && (
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
