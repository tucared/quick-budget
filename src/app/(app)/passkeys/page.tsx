import { redirect } from "next/navigation"
import { getServerUser } from "@/lib/server/data"
import { PasskeysClient } from "@/components/passkeys-client"

// Nothing in the app links here, on purpose: members need it about once.
// docs/operations.md, "Add a passkey", gives out the URL.
export default async function PasskeysPage() {
  const user = await getServerUser()
  if (!user) {
    redirect("/login")
  }

  return (
    <main className="container mx-auto px-4 py-6 max-w-2xl">
      <PasskeysClient />
    </main>
  )
}
