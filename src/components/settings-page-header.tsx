"use client"

import { useRouter } from "next/navigation"
import { ViewHeader } from "@/components/view-header"

// Whether the app opened the page from the list. A page load forgets it.
let openedFromList = false

export function markOpenedFromSettings() {
  openedFromList = true
}

/** The top line of a page opened from Settings. */
export function SettingsPageHeader({ title }: { title: string }) {
  const router = useRouter()
  // Opened by its address, what is before it can be another site: go to the list.
  const back = () => (openedFromList ? router.back() : router.replace("/settings"))

  return <ViewHeader title={title} onBack={back} />
}
