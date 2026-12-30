import { redirect } from "next/navigation"
import { getServerUser } from "@/lib/server/data"
import { SettingsClient } from "@/components/settings-client"

export default async function SettingsPage() {
  const user = await getServerUser()

  if (!user) {
    redirect("/login")
  }

  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <SettingsClient householdId={user.householdId} />
    </main>
  )
}
