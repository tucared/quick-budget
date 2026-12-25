import { useSyncExternalStore } from "react"

const subscribe = () => () => {}

/**
 * Whether this browser can use passkeys. True on the server, so the login page
 * renders its passkey button at once and only the rare browser without support
 * switches, right after hydration.
 */
export function usePasskeySupport(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.PublicKeyCredential === "function",
    () => true
  )
}
