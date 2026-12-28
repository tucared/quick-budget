"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/ui/notice"
import { Field, Panel } from "@/components/ui/panel"
import { Row } from "@/components/ui/row"
import { Sheet } from "@/components/ui/sheet"
import type { TricountLink } from "@/lib/types"
import { formatExact, minus, ZERO, type Cents } from "@/lib/money"
import {
  resolveMembers,
  type HouseholdUser,
  type RegistryMember,
  type MemberMap,
} from "@/lib/tricount/mapping"
// Type-only import — erased at compile time, so the server-only sync module
// (node:crypto etc.) never enters the client bundle.
import type { SyncResult } from "@/lib/tricount/sync"

/** Per-link signed owe/owed totals (household base currency). Mirrors getTricountLinkBalances. */
type LinkBalance = { paid: Cents; share: Cents }
/** What is being changed about a link, in a sheet. */
type Editing = { linkId: string; what: "members" | "timezone" | "unlink" }
type LinkResult = { linkId: string; title: string; result?: SyncResult; error?: string }

const EXCLUDE = "__exclude__"

/**
 * Send JSON, if any, and return the JSON answer. Throws a message to show as it
 * is: the server's own when it gave one, else `failure`, marked as a network
 * error when no answer came at all.
 */
async function requestJson(method: string, path: string, failure: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    ...(body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  }).catch(() => {
    throw new Error(`${failure} — network error`)
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data || data.error) throw new Error(data?.error || failure)
  return data
}

export function TricountSyncClient({
  initialLinks,
  householdUsers,
  linkBalances,
}: {
  initialLinks: TricountLink[]
  householdUsers: HouseholdUser[]
  linkBalances: Record<string, LinkBalance>
}) {
  const router = useRouter()
  const [links, setLinks] = useState<TricountLink[]>(initialLinks)
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState<string | null>(null) // "add" | "all" | linkId | `map:${id}`
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, LinkResult>>({})
  const [editing, setEditing] = useState<Editing | null>(null)

  async function refetchLinks() {
    const res = await fetch("/api/tricount/link")
    if (res.ok) {
      const data = await res.json()
      setLinks(data.links as TricountLink[])
    }
  }

  function recordResults(rs: LinkResult[]) {
    setResults((prev) => {
      const next = { ...prev }
      for (const r of rs) next[r.linkId] = r
      return next
    })
  }

  async function run(busyKey: string, action: () => Promise<void>) {
    setBusy(busyKey)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong")
    } finally {
      setBusy(null)
    }
  }

  async function syncRequest(linkId?: string) {
    const data = await requestJson("POST", "/api/tricount/sync", "Sync failed", linkId ? { linkId } : {})
    recordResults((data.results ?? []) as LinkResult[])
    // The sync worked, so failing to reload the links must not read as if it hadn't.
    await refetchLinks().catch(() => {})
    router.refresh()
  }

  /** Sync after a save that worked: if this fails, say that the save didn't. */
  async function syncAfterSave(linkId: string, saved: string) {
    try {
      await syncRequest(linkId)
    } catch (e) {
      throw new Error(`${saved}, but not synced: ${e instanceof Error ? e.message : "Sync failed"}`, {
        cause: e,
      })
    }
  }

  async function patchLink(
    id: string,
    change: { is_active?: boolean; member_map?: MemberMap; timezone?: string },
    failure: string
  ) {
    const data = await requestJson("PATCH", "/api/tricount/link", failure, { id, ...change })
    // Show what was saved now: the sync that follows may fail.
    setLinks((prev) => prev.map((l) => (l.id === id ? (data.link as TricountLink) : l)))
  }

  function syncOne(linkId: string) {
    return run(linkId, () => syncRequest(linkId))
  }

  function syncAll() {
    return run("all", () => syncRequest())
  }

  function connect() {
    return run("add", async () => {
      const data = await requestJson("POST", "/api/tricount/link", "Could not connect", { url })
      const link = data.link as TricountLink
      setUrl("")
      setLinks((prev) => [...prev, link])
      // Immediately pull the ledger so members + expenses populate.
      await syncAfterSave(link.id, "Connected")
    })
  }

  function setActive(linkId: string, active: boolean) {
    return run(linkId, async () => {
      await patchLink(linkId, { is_active: active }, "Could not update")
      // Resuming pulls anything that changed while paused.
      if (active) await syncAfterSave(linkId, "Resumed")
    })
  }

  function disconnect(linkId: string) {
    return run(linkId, async () => {
      // Unlink always removes the mirrored expenses too (no orphan-leaving
      // "keep" variant). Pause is the way to freeze a finished tricount.
      await requestJson(
        "DELETE",
        `/api/tricount/link?id=${encodeURIComponent(linkId)}`,
        "Could not remove"
      )
      setLinks((prev) => prev.filter((l) => l.id !== linkId))
      setEditing(null)
      // Deleting mirrored expenses changes the rest of the app.
      router.refresh()
    })
  }

  function saveMapping(linkId: string, memberMap: MemberMap) {
    return run(`map:${linkId}`, async () => {
      await patchLink(linkId, { member_map: memberMap }, "Could not save mapping")
      setEditing(null)
      // Re-sync so the new mapping reshapes expenses and balances immediately.
      await syncAfterSave(linkId, "Mapping saved")
    })
  }

  function saveTimezone(linkId: string, timezone: string) {
    return run(`tz:${linkId}`, async () => {
      await patchLink(linkId, { timezone }, "Could not save timezone")
      setEditing(null)
      // Re-sync so corrected calendar dates land immediately — content_hash
      // includes the date, so shifted entries re-reconcile their expense_date.
      await syncAfterSave(linkId, "Timezone saved")
    })
  }

  const edited = links.find((link) => link.id === editing?.linkId)
  const sheet = { error, onClose: () => { if (busy === null) setEditing(null) } }
  function edit(next: Editing) {
    setError(null)
    setEditing(next)
  }

  return (
    <>
      {links.length === 0 && (
        <p className="pb-4 text-xs text-muted-foreground">
          Connect a Tricount to count what your household pays in it. What someone of your household paid counts in
          full; what anyone else paid doesn&apos;t, nor do income and reimbursements.
        </p>
      )}

      {links.map((link) => (
        <LinkSection
          key={link.id}
          link={link}
          householdUsers={householdUsers}
          balance={linkBalances[link.id]}
          result={results[link.id]}
          busy={busy}
          onEdit={(what) => edit({ linkId: link.id, what })}
          onSync={() => syncOne(link.id)}
          onSetActive={(active) => setActive(link.id, active)}
        />
      ))}
      {links.length > 1 && (
        <Button variant="outline" className="mb-8 w-full" onClick={syncAll} disabled={busy !== null}>
          {busy === "all" ? "Syncing…" : "Sync all"}
        </Button>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void connect()
        }}
      >
        <Panel className="mb-4">
          <Field>
            <input
              className="h-12 w-full min-w-0 bg-transparent placeholder:text-muted-foreground"
              placeholder="https://tricount.com/…"
              aria-label={links.length > 0 ? "Link of another Tricount" : "Link of the Tricount"}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              inputMode="url"
              autoComplete="off"
            />
          </Field>
        </Panel>
        <Button type="submit" className="w-full" disabled={!url.trim() || busy !== null}>
          {busy === "add" ? "Connecting…" : links.length > 0 ? "Connect another" : "Connect"}
        </Button>
      </form>
      {!editing && <Notice>{error}</Notice>}

      {edited && editing?.what === "members" && (
        <MappingEditor
          {...sheet}
          members={(edited.members ?? []) as unknown as RegistryMember[]}
          householdUsers={householdUsers}
          manual={(edited.member_map ?? {}) as MemberMap}
          saving={busy !== null}
          onSave={(map) => saveMapping(edited.id, map)}
        />
      )}
      {edited && editing?.what === "timezone" && (
        <TimezoneEditor
          {...sheet}
          current={edited.timezone}
          saving={busy !== null}
          onSave={(timezone) => saveTimezone(edited.id, timezone)}
        />
      )}
      {edited && editing?.what === "unlink" && (
        <Sheet
          open
          onOpenChange={(open) => !open && sheet.onClose()}
          title={`Unlink ${edited.title || "this Tricount"}?`}
          footer={
            <>
              <Button variant="outline" onClick={sheet.onClose} disabled={busy !== null}>Cancel</Button>
              <Button onClick={() => disconnect(edited.id)} disabled={busy !== null}>
                {busy ? "Unlinking…" : "Unlink & delete"}
              </Button>
            </>
          }
        >
          <p className="py-2">
            This also deletes every expense it brought in. To keep those of a finished Tricount, pause it instead.
          </p>
          <Notice>{error}</Notice>
        </Sheet>
      )}
    </>
  )
}

function LinkSection({
  link,
  householdUsers,
  balance,
  result,
  busy,
  onEdit,
  onSync,
  onSetActive,
}: {
  link: TricountLink
  householdUsers: HouseholdUser[]
  balance?: LinkBalance
  result?: LinkResult
  busy: string | null
  onEdit: (what: Editing["what"]) => void
  onSync: () => void
  onSetActive: (active: boolean) => void
}) {
  const paused = !link.is_active
  const members = (link.members ?? []) as unknown as RegistryMember[]
  const { resolved } = resolveMembers(members, householdUsers, (link.member_map ?? {}) as MemberMap)
  const undecided = resolved.filter((r) => r.status === "unset").length
  // What the household paid minus its share of it, income included. Positive: you're owed.
  const net = balance ? minus(balance.paid, balance.share) : null
  // Nothing can change while something is being saved.
  const unlessBusy = (action: () => void) => (busy === null ? action : undefined)

  return (
    <section className="mb-8">
      <h2 className="flex items-baseline gap-2 pt-2">
        <span className="min-w-0 truncate font-medium">{link.title || "Connected Tricount"}</span>
        {paused && <span className="text-xs text-muted-foreground">paused</span>}
      </h2>
      <p className="pb-2 text-xs text-muted-foreground">
        {link.last_synced_at ? `Synced ${new Date(link.last_synced_at).toLocaleString()}` : "Not synced yet"}
      </p>

      {net !== null && (
        <Row
          title={net === 0 ? "Settled up" : net < 0 ? "You owe" : "You're owed"}
          note={`paid ${formatExact(balance!.paid)}, your share ${formatExact(balance!.share)}`}
          amount={formatExact(net < 0 ? minus(ZERO, net) : net)}
        />
      )}
      {members.length > 0 && !paused && (
        <Row
          title="Member mapping"
          amount={undecided > 0 ? `${undecided} to decide` : "Done"}
          tone={undecided > 0 ? "ahead" : "neutral"}
          onClick={unlessBusy(() => onEdit("members"))}
        />
      )}
      {!paused && <Row title="Timezone" aside={link.timezone} onClick={unlessBusy(() => onEdit("timezone"))} />}
      <Row
        title={paused ? "Resume syncing" : "Pause syncing"}
        onClick={unlessBusy(() => onSetActive(paused))}
      />
      <Row title="Unlink" onClick={unlessBusy(() => onEdit("unlink"))} />

      {!paused && (
        <Button variant="outline" className="mt-4 w-full" onClick={onSync} disabled={busy !== null}>
          {busy === link.id ? "Syncing…" : "Sync now"}
        </Button>
      )}
      {result?.result && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          {result.result.created} added, {result.result.updated} updated, {result.result.deleted} removed,{" "}
          {result.result.skipped} unchanged
          {result.result.skippedForRate > 0 &&
            `. ${result.result.skippedForRate} waiting for an exchange rate: the next sync tries again`}
        </p>
      )}
      <Notice>{result?.error}</Notice>
    </section>
  )
}

const SELECT = "h-12 min-w-0 flex-1 bg-transparent outline-hidden"

interface EditorProps {
  saving: boolean
  error: string | null
  onClose: () => void
}

function MappingEditor({
  members,
  householdUsers,
  manual,
  saving,
  error,
  onClose,
  onSave,
}: EditorProps & {
  members: RegistryMember[]
  householdUsers: HouseholdUser[]
  manual: MemberMap
  onSave: (m: MemberMap) => void
}) {
  const { resolved } = resolveMembers(members, householdUsers, manual)
  // Controlled selection per membership id: a user id, "__exclude__" (outsider),
  // or "" (unset — not yet decided).
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const d: Record<string, string> = {}
    for (const r of resolved) {
      d[String(r.id)] = r.status === "mapped" ? r.userId! : r.status === "excluded" ? EXCLUDE : ""
    }
    return d
  })
  const [dirty, setDirty] = useState<Set<string>>(new Set())

  function change(id: string, value: string) {
    setDraft((prev) => ({ ...prev, [id]: value }))
    setDirty((prev) => new Set(prev).add(id))
  }

  function save() {
    // Preserve existing decisions; apply only what the user changed. "" clears
    // the entry back to unset; otherwise store the user id or null (exclude).
    const next: MemberMap = { ...manual }
    for (const id of dirty) {
      const v = draft[id]
      if (v === "") delete next[id]
      else next[id] = v === EXCLUDE ? null : v
    }
    onSave(next)
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Member mapping"
      footer={<Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save and sync"}</Button>}
    >
      <p className="pb-4 text-xs text-muted-foreground">
        Who in this Tricount is of your household? What the others paid doesn&apos;t count.
      </p>
      <Panel>
        {members.map((m) => (
          <Field key={m.id} className="gap-2">
            <span className="max-w-[50%] shrink-0 truncate">{m.name}</span>
            <select
              value={draft[String(m.id)] ?? ""}
              onChange={(e) => change(String(m.id), e.target.value)}
              className={`${SELECT} text-right`}
            >
              <option value="">Choose…</option>
              {householdUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || u.email}
                </option>
              ))}
              <option value={EXCLUDE}>Someone else</option>
            </select>
          </Field>
        ))}
      </Panel>
      <Notice>{error}</Notice>
    </Sheet>
  )
}

// All IANA zones the runtime knows, for the per-tricount timezone picker.
// Computed once; falls back to an empty list on older runtimes (the current
// zone is always merged in below so the select still shows it).
const TIME_ZONES: string[] = (() => {
  const f = (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] })
    .supportedValuesOf
  try {
    return f ? f("timeZone") : []
  } catch {
    return []
  }
})()

function TimezoneEditor({
  current,
  saving,
  error,
  onClose,
  onSave,
}: EditorProps & { current: string; onSave: (tz: string) => void }) {
  const [value, setValue] = useState(current)
  // Always include the current zone even if the runtime's list omits it.
  const zones = TIME_ZONES.includes(current) ? TIME_ZONES : [current, ...TIME_ZONES]

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Timezone"
      footer={
        <Button onClick={() => onSave(value)} disabled={saving || value === current}>
          {saving ? "Saving…" : "Save and sync"}
        </Button>
      }
    >
      <p className="pb-4 text-xs text-muted-foreground">
        Tricount keeps the time of an expense in UTC. In the right timezone, an expense gets the same date here as
        there.
      </p>
      <Panel>
        <Field>
          <select
            aria-label="Timezone"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={SELECT}
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </Field>
      </Panel>
      <Notice>{error}</Notice>
    </Sheet>
  )
}
