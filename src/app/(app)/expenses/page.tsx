import { redirect } from "next/navigation"
import { monthPrefix } from "@/lib/date-utils"
import { getToday } from "@/lib/server/today"
import {
  getServerUser,
  getExpensesAndCategories,
  computeTopCategoryIds,
  getBudgetAndAllowanceSummary,
} from "@/lib/server/data"
import { ExpensesPageClient } from "@/components/expenses-page-client"

// Shown again at once within five minutes, like Budget.
export const unstable_dynamicStaleTime = 300

export default async function ExpensesPage() {
  const month = `${monthPrefix(await getToday())}-01`
  const [user, { expenses, categories }, budgets] = await Promise.all([
    getServerUser(),
    getExpensesAndCategories(),
    // Without them the form asks itself: no reason to fail the page.
    getBudgetAndAllowanceSummary(month).catch((error) => {
      console.error(error)
      return null
    }),
  ])

  if (!user) {
    redirect("/login")
  }

  const topCategoryIds = computeTopCategoryIds(expenses, categories)

  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <ExpensesPageClient
        initialExpenses={expenses}
        initialCategories={categories}
        initialTopCategoryIds={topCategoryIds}
        initialBudgets={budgets && { month, rows: [...budgets.budgets, ...budgets.allowances] }}
      />
    </main>
  )
}
