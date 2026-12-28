"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase"
import { clearStorageKeys } from "@/lib/types"

export function SignOutButton() {
  const router = useRouter()

  async function signOut() {
    clearStorageKeys()
    await createClient().auth.signOut()
    router.push("/")
    router.refresh()
  }

  return <Button variant="outline" className="w-full" onClick={signOut}>Sign out</Button>
}
