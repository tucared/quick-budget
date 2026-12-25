/**
 * What went wrong in a passkey ceremony, from the error of supabase-js.
 *
 * - `cancelled`: the member closed the prompt, it timed out, or the device has
 *   no passkey for this app. Browsers report all three as NotAllowedError, on
 *   purpose, so a page can't find out which accounts exist.
 * - `rejected`: Supabase refused the passkey. Mostly one removed on /passkeys
 *   but still in the password manager: that returns webauthn_verification_failed,
 *   not the webauthn_credential_not_found of Supabase's docs.
 */
export type PasskeyFailure =
  | "cancelled"
  | "rejected"
  | "already-registered"
  | "disabled"
  | "network"
  | "other"

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined
}

export function classifyPasskeyError(error: unknown): PasskeyFailure {
  const code = field(error, "code")
  const name = field(error, "name")

  // WebAuthnError copies the browser error's name, or keeps it in `cause`.
  if (
    code === "ERROR_CEREMONY_ABORTED" ||
    name === "NotAllowedError" ||
    field(field(error, "cause"), "name") === "NotAllowedError"
  ) {
    return "cancelled"
  }
  if (code === "webauthn_verification_failed" || code === "webauthn_credential_not_found") {
    return "rejected"
  }
  if (
    code === "webauthn_credential_exists" ||
    code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"
  ) {
    return "already-registered"
  }
  if (code === "passkey_disabled") return "disabled"
  if (name === "AuthRetryableFetchError") return "network"
  return "other"
}
