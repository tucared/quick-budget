import { EXPENSE_ROW_HEIGHT } from "@/components/expense-row-height"
import { Skeleton } from "@/components/ui/skeleton"

export default function ExpensesLoading() {
  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <div className="mb-6 space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-9 w-24" />
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className={`${EXPENSE_ROW_HEIGHT} px-1 pt-1.5`}>
            <Skeleton className="h-5 w-full" />
          </div>
        ))}
      </div>
    </main>
  )
}
