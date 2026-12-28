import type { ReactNode } from "react"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { Button } from "@/components/ui/button"

/** The column every page is in. */
export function Page({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-md px-4 pt-2 pb-6">{children}</main>
}

/** The bar on top of a page: its title, with a way back when it isn't in the tab bar. */
export function PageHeader({ title, backTo }: { title: string; backTo?: string }) {
  return (
    <div className="flex h-12 items-center">
      {backTo && (
        <Button asChild variant="ghost" size="icon" className="-ml-3.5">
          <Link href={backTo} aria-label="Back">
            <ChevronLeft />
          </Link>
        </Button>
      )}
      <h1 className="font-medium">{title}</h1>
    </div>
  )
}
