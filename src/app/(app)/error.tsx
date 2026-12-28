"use client"

import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Page, PageHeader } from "@/components/ui/page"

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("Application error:", error)
  }, [error])

  return (
    <Page>
      <PageHeader title="Something went wrong" />
      <p>This page can&apos;t be shown right now.</p>
      {process.env.NODE_ENV === "development" && (
        <Notice>
          {error.message} {error.digest && `(${error.digest})`}
        </Notice>
      )}
      <div className="mt-6 flex gap-2 *:flex-1">
        <Button variant="outline" onClick={() => { window.location.href = "/expenses" }}>Go to expenses</Button>
        <Button onClick={() => retry()}>Try again</Button>
      </div>
    </Page>
  )
}
