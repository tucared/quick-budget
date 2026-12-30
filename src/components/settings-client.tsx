"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { ChevronRight, KeyRound, LayoutTemplate } from "lucide-react"
import { usePageView } from "@/lib/hooks/use-page-view"
import { EditTemplateView } from "@/components/edit-template-view"

const ROW = "h-12 w-full flex items-center gap-2 px-2.5 rounded-md border bg-card text-sm font-medium text-left active:opacity-60"

interface SettingsClientProps {
  householdId: string
  /** The Tricount section. */
  children: ReactNode
}

export function SettingsClient({ householdId, children }: SettingsClientProps) {
  const { view, open, back } = usePageView()

  if (view?.name === "template") return <EditTemplateView householdId={householdId} onBack={back} />

  return (
    <div className="space-y-6">
      <button type="button" className={ROW} onClick={() => open("template")}>
        <LayoutTemplate className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Budget template</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </button>

      {children}

      <Link href="/passkeys" className={ROW}>
        <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Passkeys</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </Link>
    </div>
  )
}
