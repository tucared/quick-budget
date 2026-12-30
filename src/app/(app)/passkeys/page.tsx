import { redirect } from "next/navigation"
import { getServerUser } from "@/lib/server/data"
import { SettingsPageHeader } from "@/components/settings-page-header"
import { PasskeysClient } from "@/components/passkeys-client"

// Shows at once when opened again within five minutes, without a skeleton.
export const unstable_dynamicStaleTime = 300

export default async function PasskeysPage() {
  const user = await getServerUser()
  if (!user) {
    redirect("/login")
  }

  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <SettingsPageHeader title="Passkeys" />
      <PasskeysClient />
    </main>
  )
}
