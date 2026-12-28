import { redirect } from "next/navigation"
import { SignOutButton } from "@/components/sign-out-button"
import { Page, PageHeader } from "@/components/ui/page"
import { Row } from "@/components/ui/row"
import { getServerUser } from "@/lib/server/data"

export default async function SettingsPage() {
  const user = await getServerUser()
  if (!user) redirect("/login")

  return (
    <Page>
      <PageHeader title="Settings" />
      <Row title="Order of categories" href="/settings/categories" />
      <Row title="Tricount" href="/sync" />
      <Row title="Passkeys" href="/passkeys" />
      <div className="mt-6">
        <SignOutButton />
        <p className="py-2 text-xs text-muted-foreground">Signed in as {user.email}</p>
      </div>
    </Page>
  )
}
