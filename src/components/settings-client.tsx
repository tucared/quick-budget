"use client"

import Link from "next/link"
import { ArrowUpDown, ChevronRight, KeyRound, LayoutTemplate, RefreshCw, type LucideIcon } from "lucide-react"
import { usePageView } from "@/lib/hooks/use-page-view"
import { markOpenedFromSettings } from "@/components/settings-page-header"
import { EditCategoryOrderView } from "@/components/edit-category-order-view"
import { EditTemplateView } from "@/components/edit-template-view"

const ROW = "h-12 w-full flex items-center gap-2 px-2.5 rounded-md border bg-card text-sm font-medium text-left active:opacity-60"

export function SettingsClient({ householdId }: { householdId: string }) {
  const { view, open, back } = usePageView()

  if (view?.name === "template") return <EditTemplateView householdId={householdId} onBack={back} />
  if (view?.name === "category-order") return <EditCategoryOrderView householdId={householdId} onBack={back} />

  return (
    <div className="space-y-2">
      <button type="button" className={ROW} onClick={() => open("template")}>
        <RowContent icon={LayoutTemplate} label="Budget template" />
      </button>
      <button type="button" className={ROW} onClick={() => open("category-order")}>
        <RowContent icon={ArrowUpDown} label="Categories" />
      </button>
      <Link href="/settings/tricount" prefetch onNavigate={markOpenedFromSettings} className={ROW}>
        <RowContent icon={RefreshCw} label="Tricount" />
      </Link>
      <Link href="/passkeys" prefetch onNavigate={markOpenedFromSettings} className={ROW}>
        <RowContent icon={KeyRound} label="Passkeys" />
      </Link>
    </div>
  )
}

function RowContent({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="flex-1">{label}</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" />
    </>
  )
}
