import { createClient } from "@/lib/supabase"

/**
 * Listens to a household's private Realtime topic. Returns the function that stops it.
 *
 * Waits for the session's token before joining: a join without it is refused, and
 * only tried again seconds later. Every change made in between would be missed.
 * The token is handed over, not left to `setAuth()` to look up: when two topics
 * start together, the first of two lookups ends before any token is set.
 *
 * Calls `onMissed` on joining again after the connection was lost, and on joining
 * only after a failure: what was broadcast meanwhile is not sent again.
 */
export function listenToPrivateTopic(
  topic: string,
  onBroadcast: (payload: unknown) => void,
  onMissed: () => void
): () => void {
  const supabase = createClient()
  let channel: ReturnType<typeof supabase.channel> | undefined
  let stopped = false
  let isFirstStatus = true

  async function join() {
    try {
      const { data } = await supabase.auth.getSession()
      await supabase.realtime.setAuth(data.session?.access_token)
    } catch (error) {
      // Join anyway: Realtime keeps trying until it has a token.
      console.error("Failed to give Realtime the session's token:", error)
    }
    if (stopped) return
    channel = supabase
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: "*" }, (message) => onBroadcast(message.payload))
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && !isFirstStatus && !stopped) onMissed()
        isFirstStatus = false
      })
  }
  join()

  return () => {
    stopped = true
    if (channel) supabase.removeChannel(channel)
  }
}
