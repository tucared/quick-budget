import { redirect } from "next/navigation"
import { isValidIsoDate, monthPrefix } from "@/lib/date-utils"
import { getToday } from "@/lib/server/today"
import {
  getServerUser,
  getBudgetAndAllowanceSummary,
  getMonthlyBudgetTarget,
  getExpensesAndCategories,
} from "@/lib/server/data"
import { BudgetPageContent } from "@/components/budget-page-content"

// A tab opened again within five minutes shows at once what it had, and then loads
// the newest itself (useKeptPage). Not the expenses: one just saved would seem lost.
export const unstable_dynamicStaleTime = 300

interface BudgetPageProps {
  searchParams: Promise<{ month?: string }>
}

export default async function BudgetPage({ searchParams }: BudgetPageProps) {
  const { month } = await searchParams

  // Shape alone isn't enough (?month=2026-99 passes the regex but is not a
  // month) — require the resulting first-of-month to be a real calendar date.
  let budgetMonth: string
  if (month && /^\d{4}-\d{2}$/.test(month) && isValidIsoDate(`${month}-01`)) {
    budgetMonth = `${month}-01`
  } else {
    budgetMonth = `${monthPrefix(await getToday())}-01`
  }

  const [user, { budgets, allowances }, target, { expenses, categories }] = await Promise.all([
    getServerUser(),
    getBudgetAndAllowanceSummary(budgetMonth),
    getMonthlyBudgetTarget(budgetMonth),
    getExpensesAndCategories({ mode: "monthly", month: budgetMonth }),
  ])

  if (!user) {
    redirect("/login")
  }

  return (
    <main className="container mx-auto px-4 py-6 max-w-6xl">
      <BudgetPageContent
        initialBudgets={budgets}
        initialAllowances={allowances}
        initialTarget={target}
        initialExpenses={expenses}
        categories={categories}
        householdId={user.householdId}
        budgetMonth={budgetMonth}
      />
    </main>
  )
}
