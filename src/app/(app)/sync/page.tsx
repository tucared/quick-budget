import { redirect } from "next/navigation"
import {
  getServerUser,
  getTricountLinks,
  getHouseholdUsers,
  getTricountLinkBalances,
} from "@/lib/server/data"
import { TricountSyncClient } from "@/components/tricount-sync-client"
import { Page, PageHeader } from "@/components/ui/page"

export default async function SyncPage() {
  const [user, links, users, linkBalances] = await Promise.all([
    getServerUser(),
    getTricountLinks(),
    getHouseholdUsers(),
    getTricountLinkBalances(),
  ])

  if (!user) {
    redirect("/login")
  }

  return (
    <Page>
      <PageHeader title="Tricount" backTo="/settings" />
      <TricountSyncClient
        initialLinks={links}
        householdUsers={users}
        linkBalances={linkBalances}
      />
    </Page>
  )
}
