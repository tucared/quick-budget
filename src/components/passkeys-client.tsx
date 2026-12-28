"use client"

import { useEffect, useState } from "react"
import type { AuthPasskeyListResponse, PasskeyListItem } from "@supabase/supabase-js"
import { format } from "date-fns"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Row } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import { classifyPasskeyError } from "@/lib/passkey-errors"
import { usePasskeySupport } from "@/lib/hooks/use-passkey-support"
import { createClient } from "@/lib/supabase"

const nameOf = (passkey: PasskeyListItem) => passkey.friendly_name || "Passkey"
const day = (iso: string) => format(new Date(iso), "d MMM yyyy")

const fetchPasskeys = () => createClient().auth.passkey.list()

function addErrorMessage(error: unknown): string | null {
  switch (classifyPasskeyError(error)) {
    case "cancelled":
      return null
    case "already-registered":
      return "This device or password manager already has a passkey for Quick Budget."
    case "disabled":
      return "Passkeys are turned off here."
    case "network":
      return "Unable to reach the server. Check your connection."
    default:
      return "Could not add the passkey. Try again."
  }
}

export function PasskeysClient() {
  const supported = usePasskeySupport()
  const [passkeys, setPasskeys] = useState<PasskeyListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)

  const showList = ({ data, error: listError }: AuthPasskeyListResponse) => {
    if (listError) {
      setError(
        classifyPasskeyError(listError) === "disabled"
          ? "Passkeys are turned off here."
          : "Could not load your passkeys."
      )
      return
    }
    setPasskeys(data)
  }

  useEffect(() => {
    let mounted = true
    void fetchPasskeys().then((response) => {
      if (mounted) showList(response)
    })
    return () => {
      mounted = false
    }
  }, [])

  const add = async () => {
    setBusy(true)
    setError(null)
    try {
      const { error: addError } = await createClient().auth.registerPasskey()
      if (addError) setError(addErrorMessage(addError))
      else showList(await fetchPasskeys())
    } catch {
      setError("Could not add the passkey. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const remove = async (passkeyId: string) => {
    setBusy(true)
    setError(null)
    try {
      const { error: removeError } = await createClient().auth.passkey.delete({ passkeyId })
      if (removeError) {
        setError("Could not remove the passkey. Try again.")
        return
      }
      setConfirming(null)
      showList(await fetchPasskeys())
    } catch {
      setError("Could not remove the passkey. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const removing = passkeys?.find((passkey) => passkey.id === confirming)

  return (
    <>
      <p className="pb-4 text-xs text-muted-foreground">
        Sign in with your fingerprint, face or screen lock instead of your password. Your password keeps working.
      </p>

      {passkeys?.length === 0 && <p className="pb-4">You have no passkey yet.</p>}
      {passkeys?.map((passkey) => (
        <Row
          key={passkey.id}
          title={nameOf(passkey)}
          note={passkey.last_used_at ? `used ${day(passkey.last_used_at)}` : `added ${day(passkey.created_at)}`}
          onClick={() => {
            setError(null)
            setConfirming(passkey.id)
          }}
        />
      ))}

      {!removing && <Notice>{error}</Notice>}
      {supported ? (
        <Button className="mt-4 w-full" onClick={add} disabled={busy || passkeys === null}>
          Add a passkey
        </Button>
      ) : (
        <p className="py-2 text-xs text-muted-foreground">This browser doesn&apos;t support passkeys.</p>
      )}

      {removing && (
        <Sheet
          open
          onOpenChange={(open) => !open && !busy && setConfirming(null)}
          title={nameOf(removing)}
          footer={
            <>
              <Button variant="outline" disabled={busy} onClick={() => setConfirming(null)}>Cancel</Button>
              <Button disabled={busy} onClick={() => remove(removing.id)}>{busy ? "Removing…" : "Remove"}</Button>
            </>
          }
        >
          <p className="py-2">Remove this passkey? It stops working here. Delete it from your password manager too.</p>
          <Notice>{error}</Notice>
        </Sheet>
      )}
    </>
  )
}
