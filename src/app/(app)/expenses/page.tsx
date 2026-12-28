import { Suspense } from "react"
import { redirect } from "next/navigation"
import { getServerUser, getExpensesAndCategories } from "@/lib/server/data"
import { PAGE_SIZE } from "@/lib/expense-rows"
import { ExpensesPageClient } from "@/components/expenses-page-client"
import { Page } from "@/components/ui/page"
import { Skeleton } from "@/components/ui/skeleton"

export default function ExpensesPage() {
  return (
    <Page>
      <div className="pt-2">
        <Suspense fallback={<ExpensesPageSkeleton />}>
          <ExpensesPageData />
        </Suspense>
      </div>
    </Page>
  )
}

async function ExpensesPageData() {
  const [user, { expenses, categories }] = await Promise.all([
    getServerUser(),
    getExpensesAndCategories({ mode: "recent", limit: PAGE_SIZE }),
  ])

  if (!user) {
    redirect("/login")
  }

  return <ExpensesPageClient initialExpenses={expenses} initialCategories={categories} />
}

/** The page's own heights, so that nothing jumps when it is loaded. */
function ExpensesPageSkeleton() {
  return (
    <>
      <Skeleton className="mb-20 h-70 w-full" />
      <Skeleton className="mb-12 h-12 w-full" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-11 items-center"><Skeleton className="h-5 w-full" /></div>
      ))}
    </>
  )
}
