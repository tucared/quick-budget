import { redirect } from "next/navigation"
import {
  getServerUser,
  getExpensesAndCategories,
  computeTopCategoryIds,
} from "@/lib/server/data"
import { ExpensesPageClient } from "@/components/expenses-page-client"

// Shown again at once within five minutes, like Budget.
export const unstable_dynamicStaleTime = 300

export default async function ExpensesPage() {
  const [user, { expenses, categories }] = await Promise.all([
    getServerUser(),
    getExpensesAndCategories(),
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
      />
    </main>
  )
}
