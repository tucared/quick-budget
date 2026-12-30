import { Skeleton } from "@/components/ui/skeleton"

export default function ExpensesLoading() {
  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <div className="mb-6 space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-9 w-24" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </main>
  )
}
