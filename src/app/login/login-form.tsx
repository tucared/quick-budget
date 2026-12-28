"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase"
import { classifyPasskeyError } from "@/lib/passkey-errors"
import { usePasskeySupport } from "@/lib/hooks/use-passkey-support"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Field, Panel } from "@/components/ui/panel"

const INPUT = "h-12 w-full min-w-0 bg-transparent"
const NETWORK_ERROR = "Unable to reach the server. Check your connection."

// Full-document navigation (not a soft router.replace): sends the freshly
// set auth cookies in a top-level request and re-runs middleware with no
// stale Router Cache, so the first post-login navigation lands on
// /expenses instead of bouncing back to /login. Callers leave their button on
// "Signing in…" until the document unloads (prevents a double submit).
function enterApp() {
  window.location.replace("/expenses")
}

export default function LoginForm() {
  const passkeySupported = usePasskeySupport()
  const [passwordChosen, setPasswordChosen] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const showPassword = passwordChosen || !passkeySupported

  const switchTo = (method: "passkey" | "password") => {
    setError("")
    setPasswordChosen(method === "password")
  }

  const handlePasskeyLogin = async () => {
    setError("")
    setLoading(true)

    try {
      const { error: signInError } = await createClient().auth.signInWithPasskey()
      if (!signInError) {
        enterApp()
        return
      }

      switch (classifyPasskeyError(signInError)) {
        case "cancelled":
          break
        case "network":
          setError(NETWORK_ERROR)
          break
        case "rejected":
          setError("This passkey wasn't accepted. Sign in with your password.")
          setPasswordChosen(true)
          break
        case "disabled":
          setError("Passkeys aren't available here. Sign in with your password.")
          setPasswordChosen(true)
          break
        default:
          setError("The passkey didn't work. Try again, or use your password.")
      }
    } catch (_err) {
      setError("An unexpected error occurred")
    }
    setLoading(false)
  }

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)

    try {
      const supabase = createClient()
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (signInError) {
        const isNetwork = signInError.message?.toLowerCase().includes("fetch")
        setError(isNetwork ? NETWORK_ERROR : "Invalid email or password")
        setLoading(false)
        return
      }

      enterApp()
    } catch (_err) {
      setError("An unexpected error occurred")
      setLoading(false)
    }
  }

  const other = passkeySupported && (
    <Button
      variant="ghost"
      className="w-full text-muted-foreground"
      disabled={loading}
      onClick={() => switchTo(showPassword ? "passkey" : "password")}
    >
      {showPassword ? "Use a passkey instead" : "Use password instead"}
    </Button>
  )

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <h1 className="pb-6 text-big">Quick Budget</h1>
      <Notice>{error}</Notice>
      {showPassword ? (
        <form onSubmit={handlePasswordLogin}>
          <Panel className="mb-4">
            <Field className="gap-2">
              <span className="w-24 shrink-0 text-muted-foreground">Email</span>
              <input
                name="email"
                type="email"
                className={INPUT}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                autoFocus
              />
            </Field>
            <Field className="gap-2">
              <span className="w-24 shrink-0 text-muted-foreground">Password</span>
              <input
                name="password"
                type="password"
                className={INPUT}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </Field>
          </Panel>
          <Button type="submit" className="mb-2 w-full" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>
          {other}
        </form>
      ) : (
        <>
          <Button className="mb-2 w-full" disabled={loading} onClick={handlePasskeyLogin}>
            {loading ? "Signing in…" : "Sign in with passkey"}
          </Button>
          {other}
        </>
      )}
    </main>
  )
}
