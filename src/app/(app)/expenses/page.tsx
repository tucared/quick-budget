import { redirect } from "next/navigation"
import {
  getServerUser,
  getExpensesAndCategories,
  computeTopCategoryIds,
} from "@/lib/server/data"
import { PAGE_SIZE } from "@/lib/expense-rows"
import { ExpensesPageClient } from "@/components/expenses-page-client"

export default async function ExpensesPage() {
  const [user, { expenses, categories }] = await Promise.all([
    getServerUser(),
    getExpensesAndCategories({ mode: "recent", limit: PAGE_SIZE }),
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
