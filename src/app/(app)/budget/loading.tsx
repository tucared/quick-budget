import { Skeleton } from "@/components/ui/skeleton"

/** As high as the page it stands for, so that nothing jumps when that comes. */
export default function BudgetLoading() {
  return (
    <main className="container mx-auto px-4 py-6 max-w-6xl">
      <div className="h-9 flex items-center mb-6">
        <Skeleton className="h-6 w-40 ml-11" />
      </div>
      <div className="space-y-6">
        <Skeleton className="h-[122px] w-full" />
        <Skeleton className="h-[186px] w-full" />
        <div className="space-y-2 pt-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] w-full" />
          ))}
        </div>
      </div>
    </main>
  )
}
