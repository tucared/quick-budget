import { Suspense } from "react"
import { redirect } from "next/navigation"
import { isValidIsoDate, monthPrefix } from "@/lib/date-utils"
import { getToday } from "@/lib/server/today"
import { getServerUser, getBudgetRows, getMonthlyBudgetTarget, getExpensesAndCategories } from "@/lib/server/data"
import { BudgetPageContent } from "@/components/budget-page-content"
import { Page } from "@/components/ui/page"
import { Skeleton } from "@/components/ui/skeleton"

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

  return (
    <Page>
      <Suspense fallback={<BudgetPageSkeleton />}>
        <BudgetPageData budgetMonth={budgetMonth} />
      </Suspense>
    </Page>
  )
}

async function BudgetPageData({ budgetMonth }: { budgetMonth: string }) {
  const [user, rows, target, { expenses, categories }] = await Promise.all([
    getServerUser(),
    getBudgetRows(budgetMonth),
    getMonthlyBudgetTarget(budgetMonth),
    getExpensesAndCategories({ mode: "monthly", month: budgetMonth }),
  ])

  if (!user) {
    redirect("/login")
  }

  return (
    <BudgetPageContent
      initialRows={rows}
      initialTarget={target}
      initialExpenses={expenses}
      categories={categories}
      householdId={user.householdId}
      budgetMonth={budgetMonth}
    />
  )
}

/** The page's own heights, so that nothing jumps when it is loaded. */
function BudgetPageSkeleton() {
  return (
    <>
      <div className="flex h-12 items-center"><Skeleton className="h-5 w-32" /></div>
      <div className="flex h-21 items-end justify-end pb-4"><Skeleton className="h-10 w-24" /></div>
      <Skeleton className="mb-8 h-18 w-full" />
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-12 items-center"><Skeleton className="h-5 w-full" /></div>
      ))}
    </>
  )
}
