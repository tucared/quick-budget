import { afterEach, describe, it, expect, vi } from "vitest"
import { fetchRegistry, parseTricountToken } from "./client"
import { publicSyncErrorMessage } from "./sync"

describe("parseTricountToken", () => {
  it("extracts the token from a full share URL", () => {
    expect(parseTricountToken("https://tricount.com/tSRhtvSJtYyDukBmBw")).toBe(
      "tSRhtvSJtYyDukBmBw"
    )
  })

  it("handles a trailing slash", () => {
    expect(parseTricountToken("https://tricount.com/tSRhtvSJtYyDukBmBw/")).toBe(
      "tSRhtvSJtYyDukBmBw"
    )
  })

  it("ignores a query string", () => {
    expect(
      parseTricountToken("https://tricount.com/tSRhtvSJtYyDukBmBw?utm_source=share&x=1")
    ).toBe("tSRhtvSJtYyDukBmBw")
  })

  it("handles a scheme-less URL", () => {
    expect(parseTricountToken("tricount.com/tSRhtvSJtYyDukBmBw")).toBe("tSRhtvSJtYyDukBmBw")
  })

  it("accepts a bare token", () => {
    expect(parseTricountToken("tSRhtvSJtYyDukBmBw")).toBe("tSRhtvSJtYyDukBmBw")
  })

  it("trims surrounding whitespace", () => {
    expect(parseTricountToken("  tSRhtvSJtYyDukBmBw \n")).toBe("tSRhtvSJtYyDukBmBw")
    expect(parseTricountToken("\t https://tricount.com/tSRhtvSJtYyDukBmBw  ")).toBe(
      "tSRhtvSJtYyDukBmBw"
    )
  })

  it("returns null for empty or whitespace-only input", () => {
    expect(parseTricountToken("")).toBeNull()
    expect(parseTricountToken("   ")).toBeNull()
  })

  it("returns null for a too-short token", () => {
    expect(parseTricountToken("abc12")).toBeNull()
  })

  it("returns null for a URL with no token path segment", () => {
    expect(parseTricountToken("https://tricount.com/")).toBeNull()
  })

  it("returns null for input that is neither a token nor a URL", () => {
    expect(parseTricountToken("not a url at all!!!")).toBeNull()
    expect(parseTricountToken("abc-def-ghi")).toBeNull()
  })
})

describe("fetchRegistry failures, as the person reads them", () => {
  afterEach(() => vi.unstubAllGlobals())

  const signedIn = () =>
    Response.json({ Response: [{ Token: { token: "t" } }, { UserPerson: { id: 1 } }] })

  // Answers in order: the sign-in, then the registry.
  async function failure(...answers: (() => Response)[]) {
    const fetchMock = vi.fn()
    for (const answer of answers) fetchMock.mockImplementationOnce(async () => answer())
    vi.stubGlobal("fetch", fetchMock)
    const error = await fetchRegistry("tAAAAAAAAAAAAAAAAA").then(
      () => null,
      (e: unknown) => e
    )
    expect(fetchMock).toHaveBeenCalledTimes(answers.length)
    return { error: error as Error, message: publicSyncErrorMessage(error) }
  }

  it("says an unknown share code can't be found", async () => {
    // What Tricount answers to a well-formed code that doesn't exist.
    const { message } = await failure(signedIn, () => Response.json({ Response: [] }))
    expect(message).toBe("This tricount can't be found. Check that its link is right.")
  })

  const timeout = () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError")
  }

  it.each<[string, (() => Response)[]]>([
    ["sign-in HTTP error", [() => new Response("detail", { status: 500 })]],
    ["sign-in without a token", [() => Response.json({ Response: [] })]],
    ["no answer to the sign-in", [timeout]],
    ["registry HTTP 404", [signedIn, () => new Response("detail", { status: 404 })]],
    ["registry HTTP 500", [signedIn, () => new Response("detail", { status: 500 })]],
    ["no answer for the registry", [signedIn, timeout]],
    ["not JSON", [signedIn, () => new Response("<html>")]],
    ["no response list", [signedIn, () => Response.json({})]],
    ["no registry in the response", [signedIn, () => Response.json({ Response: [{ Other: {} }] })]],
    [
      "participants in another shape",
      [signedIn, () => Response.json({ Response: [{ Registry: { title: "Trip", memberships: [{}] } }] })],
    ],
  ])("says Tricount isn't answering properly: %s", async (_, answers) => {
    const { error, message } = await failure(...answers)
    expect(message).toBe("Tricount isn't answering properly. Try again later.")
    expect(error.cause).toBeInstanceOf(Error)
  })
})
