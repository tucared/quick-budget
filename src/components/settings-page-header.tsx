"use client"

import { useRouter } from "next/navigation"
import { ViewHeader } from "@/components/view-header"

/** The top line of a page opened from Settings. */
export function SettingsPageHeader({ title }: { title: string }) {
  const router = useRouter()
  // Opened by its address in a new tab, there is nothing to go back to.
  const back = () => (window.history.length > 1 ? router.back() : router.push("/settings"))

  return <ViewHeader title={title} onBack={back} />
}
