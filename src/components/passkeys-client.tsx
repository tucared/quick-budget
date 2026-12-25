"use client"

import { useEffect, useState } from "react"
import type { AuthPasskeyListResponse, PasskeyListItem } from "@supabase/supabase-js"
import { format } from "date-fns"
import { KeyRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { classifyPasskeyError } from "@/lib/passkey-errors"
import { usePasskeySupport } from "@/lib/hooks/use-passkey-support"
import { createClient } from "@/lib/supabase"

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

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-sm font-medium">Passkeys</h2>
        <p className="text-xs text-muted-foreground">
          Sign in with your fingerprint, face or screen lock instead of your password. Your
          password keeps working.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {passkeys?.length === 0 && (
        <p className="text-xs text-muted-foreground">You have no passkey yet.</p>
      )}

      {passkeys && passkeys.length > 0 && (
        <ul className="divide-y border-y">
          {passkeys.map((passkey) => {
            const name = passkey.friendly_name || "Passkey"
            return (
              <li key={passkey.id} className="py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm truncate">{name}</div>
                    <div className="text-xs text-muted-foreground">
                      Added {day(passkey.created_at)}
                      {passkey.last_used_at && ` · Last used ${day(passkey.last_used_at)}`}
                    </div>
                  </div>
                  {confirming !== passkey.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground"
                      disabled={busy}
                      aria-label={`Remove ${name}`}
                      onClick={() => setConfirming(passkey.id)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
                {confirming === passkey.id && (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      It will stop working here. Delete it from your password manager too.
                    </p>
                    <div className="flex gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirming(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => remove(passkey.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {supported ? (
        <Button onClick={add} disabled={busy || passkeys === null}>
          <KeyRound />
          Add a passkey
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">This browser doesn&apos;t support passkeys.</p>
      )}
    </div>
  )
}
