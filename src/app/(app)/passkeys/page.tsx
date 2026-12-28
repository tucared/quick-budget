import { redirect } from "next/navigation"
import { getServerUser } from "@/lib/server/data"
import { PasskeysClient } from "@/components/passkeys-client"
import { Page, PageHeader } from "@/components/ui/page"

export default async function PasskeysPage() {
  const user = await getServerUser()
  if (!user) {
    redirect("/login")
  }

  return (
    <Page>
      <PageHeader title="Passkeys" backTo="/settings" />
      <PasskeysClient />
    </Page>
  )
}
