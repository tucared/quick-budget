import { describe, it, expect } from "vitest"
import { impactOn } from "@/lib/expense-impact"
import { openExpense, planExpense, type ExpenseEntry } from "@/lib/expense-plan"
import { cents } from "@/lib/money"
import type { BudgetSummary, Category, Expense } from "@/lib/types"

const category = (id: string, more: Partial<Category> = {}) =>
  ({ id, name: id, icon: "🛒", exclude_from_budget_total: false, cap_amount: null, ...more }) as Category
const dining = category("dining", { cap_amount: 10 })
const gifts = category("gifts")
const mine = category("mine", { exclude_from_budget_total: true })
const categories = [dining, gifts, mine]

const rows = [
  { category_id: "dining", category_name: "dining", allocated_amount: 200, spent_amount: 80 },
  { category_id: "mine", category_name: "mine", allocated_amount: 100, spent_amount: 30, exclude_from_budget_total: true },
] as BudgetSummary[]
const month = { budgetMonth: "2026-06-01", today: "2026-06-15", rows, categories }

const entry = (more: Partial<ExpenseEntry> = {}): ExpenseEntry => ({
  amount: cents(3500), currency: "EUR", categoryId: "dining", applyCap: true, overflowCategoryId: "mine", ...more,
})
const row = (category_id: string, amount: number, expense_date = "2026-06-03") =>
  ({ category_id, amount, converted_amount: amount, currency: "EUR", exchange_rate: 1, expense_date }) as Expense
const left = (impact: ReturnType<typeof impactOn>) => impact && [impact.before.left, impact.after.left]

describe("impactOn", () => {
  it("shows both halves of a split", () => {
    const plan = planExpense(entry(), 1, categories)
    expect(left(impactOn("dining", plan, month))).toEqual([12000, 11000])
    expect(left(impactOn("mine", plan, month))).toEqual([7000, 4500])
  })

  it("changes nothing while there is no amount", () => {
    const opened = openExpense([row("dining", 8)], categories)
    const plan = planExpense(entry({ amount: cents(0) }), 1, categories, opened)
    expect(left(impactOn("dining", plan, month, opened))).toEqual([12000, 12000])
  })

  it("overspends a category that has no allocation", () => {
    const impact = impactOn("gifts", planExpense(entry({ categoryId: "gifts" }), 1, categories), month)
    expect(impact?.after).toMatchObject({ name: "gifts", left: -3500, tone: "over" })
  })

  it("replaces what an opened expense already counts", () => {
    const opened = openExpense([row("dining", 8)], categories)
    const plan = planExpense({ ...opened.entry, amount: cents(900) }, 1, categories, opened)
    expect(left(impactOn("dining", plan, month, opened))).toEqual([12000, 11900])
  })

  it("replaces nothing in a month the expense wasn't in", () => {
    const opened = openExpense([row("dining", 8, "2026-05-31")], categories)
    expect(left(impactOn("dining", planExpense(opened.entry, 1, categories, opened), month, opened))).toEqual([12000, 11200])
  })

  it("knows a category that was deactivated since by its row, and nothing without one", () => {
    const plan = planExpense(entry(), 1, categories)
    expect(impactOn("dining", plan, { ...month, categories: [] })?.before).toMatchObject({ name: "dining", left: 12000 })
    expect(impactOn("gifts", plan, { ...month, categories: [] })).toBeNull()
  })
})
