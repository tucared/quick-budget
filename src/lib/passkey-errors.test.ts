import { describe, expect, it } from "vitest"
import { classifyPasskeyError } from "./passkey-errors"

describe("classifyPasskeyError", () => {
  it.each([
    [{ name: "NotAllowedError", code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY" }, "cancelled"],
    [
      {
        name: "WebAuthnError",
        code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
        cause: { name: "NotAllowedError" },
      },
      "cancelled",
    ],
    [{ name: "AbortError", code: "ERROR_CEREMONY_ABORTED" }, "cancelled"],
    [{ name: "AuthApiError", code: "webauthn_verification_failed" }, "rejected"],
    [{ name: "AuthApiError", code: "webauthn_credential_not_found" }, "rejected"],
    [{ name: "AuthApiError", code: "webauthn_credential_exists" }, "already-registered"],
    [
      { name: "InvalidStateError", code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" },
      "already-registered",
    ],
    [{ name: "AuthApiError", code: "passkey_disabled" }, "disabled"],
    [{ name: "AuthRetryableFetchError", code: undefined }, "network"],
    [{ name: "SecurityError", code: "ERROR_INVALID_RP_ID" }, "other"],
    [{ name: "AuthApiError", code: "webauthn_challenge_expired" }, "other"],
    [undefined, "other"],
    [null, "other"],
  ])("%o is %s", (error, expected) => {
    expect(classifyPasskeyError(error)).toBe(expected)
  })
})
