"use client"

import { useEffect } from "react"

/** Shown when the layout itself fails, so without its styles: the colors are those of globals.css. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Global application error:", error)
  }, [error])

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          backgroundColor: "hsl(40 20% 96%)",
          color: "hsl(30 5% 10%)",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <main style={{ maxWidth: "28rem", margin: "0 auto", padding: "1rem" }}>
          <h1 style={{ fontSize: "1rem", fontWeight: 500 }}>Something went wrong</h1>
          <p>The app can&apos;t be shown right now.</p>
          {process.env.NODE_ENV === "development" && (
            <p style={{ fontSize: "0.75rem", color: "hsl(4 60% 44%)" }}>
              {error.message} {error.digest && `(${error.digest})`}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              width: "100%",
              height: "3rem",
              border: 0,
              borderRadius: "4px",
              backgroundColor: "hsl(30 5% 10%)",
              color: "hsl(40 20% 96%)",
              fontSize: "1rem",
              fontWeight: 500,
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
