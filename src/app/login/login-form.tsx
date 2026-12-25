"use client"

import { useState } from "react"
import { KeyRound } from "lucide-react"
import { createClient } from "@/lib/supabase"
import { classifyPasskeyError } from "@/lib/passkey-errors"
import { usePasskeySupport } from "@/lib/hooks/use-passkey-support"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const NETWORK_ERROR = "Unable to reach the server. Check your connection."

// Full-document navigation (not a soft router.replace): sends the freshly
// set auth cookies in a top-level request and re-runs middleware with no
// stale Router Cache, so the first post-login navigation lands on
// /expenses instead of bouncing back to /login. Callers leave their button on
// "Logging in…" until the document unloads (prevents a double submit).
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
        case "unknown-passkey":
          setError("This passkey is no longer valid. Log in with your password.")
          setPasswordChosen(true)
          break
        case "disabled":
          setError("Passkeys aren't available here. Log in with your password.")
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

  const errorMessage = error && (
    <div role="alert" className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
      {error}
    </div>
  )

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md border-0 shadow-none bg-transparent">
        <CardHeader className="text-center">
          <CardTitle className="text-sm font-medium uppercase tracking-[0.15em]">Quick Budget</CardTitle>
        </CardHeader>

        {showPassword ? (
          <form onSubmit={handlePasswordLogin}>
            <CardContent className="space-y-4">
              {errorMessage}
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
            </CardContent>
            <CardFooter className="flex-col gap-2">
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Logging in..." : "Log In"}
              </Button>
              {passkeySupported && (
                <Button
                  type="button"
                  variant="link"
                  className="text-muted-foreground"
                  disabled={loading}
                  onClick={() => switchTo("passkey")}
                >
                  Use a passkey instead
                </Button>
              )}
            </CardFooter>
          </form>
        ) : (
          <CardContent className="space-y-4">
            {errorMessage}
            <div className="flex flex-col items-center gap-2">
              <Button
                type="button"
                className="h-14 w-full text-base [&_svg]:size-5"
                disabled={loading}
                onClick={handlePasskeyLogin}
              >
                <KeyRound />
                {loading ? "Logging in..." : "Sign in with passkey"}
              </Button>
              <Button
                type="button"
                variant="link"
                className="text-muted-foreground"
                disabled={loading}
                onClick={() => switchTo("password")}
              >
                Use password instead
              </Button>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  )
}
