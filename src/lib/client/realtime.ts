import { createClient } from "@/lib/supabase"

/**
 * Listens to a household's private Realtime topic. Returns the function that stops it.
 *
 * Waits for the session's token before joining: a join without it is refused, and
 * only tried again seconds later. Every change made in between would be missed.
 */
export function listenToPrivateTopic(topic: string, onBroadcast: (payload: unknown) => void): () => void {
  const supabase = createClient()
  let channel: ReturnType<typeof supabase.channel> | undefined
  let stopped = false

  supabase.realtime.setAuth().then(() => {
    if (stopped) return
    channel = supabase
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: "*" }, (message) => onBroadcast(message.payload))
      .subscribe()
  })

  return () => {
    stopped = true
    if (channel) supabase.removeChannel(channel)
  }
}
