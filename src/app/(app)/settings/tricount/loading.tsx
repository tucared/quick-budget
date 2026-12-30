import { Skeleton } from "@/components/ui/skeleton"

export default function TricountLoading() {
  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl space-y-6">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-32 w-full" />
    </main>
  )
}
