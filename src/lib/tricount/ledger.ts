import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"

/**
 * Read the household's sync ledger (tricount_entry_map), or one link's part of
 * it: all of it, or an error. The API cuts every answer at 1,000 rows
 * (`max_rows`) without saying so, and a ledger outgrows that.
 */
export async function readLedger(supabase: SupabaseClient<Database>, linkId?: string) {
  const readAfter = (id: string | undefined) => {
    let query = supabase
      .from("tricount_entry_map")
      .select(
        "id, link_id, tricount_entry_id, expense_id, content_hash, paid_converted_amount, share_converted_amount",
        { count: "exact" }
      )
      .order("id")
    if (linkId) query = query.eq("link_id", linkId)
    // Not by offset: rows deleted meanwhile would shift others out of the next page.
    if (id) query = query.gt("id", id)
    return query
  }

  const rows: NonNullable<Awaited<ReturnType<typeof readAfter>>["data"]> = []
  for (;;) {
    const { data, count, error } = await readAfter(rows.at(-1)?.id)
    if (error) return { data: null, error }
    rows.push(...data)
    // `count` is of all the rows that matched, so also of those cut off.
    if (data.length === 0 || data.length === count) return { data: rows, error: null }
  }
}
