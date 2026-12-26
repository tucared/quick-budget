import { describe, it, expect } from "vitest"
import { publicSyncErrorMessage, NothingToSyncError } from "./sync"

describe("publicSyncErrorMessage", () => {
  it("passes a message written for the person through verbatim", () => {
    const message = "Tricount returned nothing that could be synced."
    expect(publicSyncErrorMessage(new NothingToSyncError(message))).toBe(message)
  })

  it("launders internal errors instead of leaking raw detail", () => {
    const raw = 'Failed to insert expense: violates check constraint "expenses_converted_amount_check"'
    const message = publicSyncErrorMessage(new Error(raw))
    expect(message).not.toContain("check constraint")
    expect(message).not.toContain(raw)
  })

  it("launders non-Error values", () => {
    expect(typeof publicSyncErrorMessage("boom")).toBe("string")
    expect(publicSyncErrorMessage(undefined)).not.toContain("undefined")
  })
})
