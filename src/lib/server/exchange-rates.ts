import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { roundRate } from "@/lib/currency"
import type { Database } from "@/lib/database.types"
import { fetchWithTimeout } from "@/lib/fetch-with-timeout"

/**
 * The day whose rate counts for a date, which is also the day it is stored
 * under. The ECB publishes on working days only, so a weekend has Friday's. A
 * date that is still to come has today's, where today is the server's (UTC): a
 * member east of it can already be a day ahead.
 */
export function rateDay(date: string, now: Date): string {
  const today = now.toISOString().slice(0, 10)
  const day = new Date(`${date < today ? date : today}T00:00:00Z`)
  const daysSinceFriday = { 6: 1, 0: 2 }[day.getUTCDay()] ?? 0
  day.setUTCDate(day.getUTCDate() - daysSinceFriday)
  return day.toISOString().slice(0, 10)
}

/**
 * Whether the rate that Frankfurter gives for a day stays that day's rate. Until
 * the publication, around 16:00 in Frankfurt, it answers with the one before. On
 * a bank holiday it goes on doing so, which is only certain two days later:
 * its answers can come from a cache that keeps them for 24 hours.
 */
export function isFinalRate(day: string, publishedOn: string, now: Date): boolean {
  const twoDaysLater = new Date(`${day}T00:00:00Z`)
  twoDaysLater.setUTCDate(twoDaysLater.getUTCDate() + 2)
  return publishedOn === day || now >= twoDaysLater
}

/**
 * Looks up the rate from one currency to another on a date: what one unit of
 * `from` is worth in `to`, in the 6 decimals an expense stores. Null when there
 * is none: Frankfurter is down or doesn't have the currency, or the rate is 0 in
 * those decimals. Never an estimate.
 *
 * Rates come from the exchange_rates table, else from Frankfurter
 * (https://frankfurter.dev: the ECB's rates, no key needed), and are stored once
 * final. Each lookup made here asks for a currency and day only once, also when
 * that fails, so make one per request or sync.
 */
export function createRateLookup(supabase: SupabaseClient<Database>) {
  const asked = new Map<string, Promise<number | null>>()

  const rateToEur = (currency: string, day: string) => {
    const key = `${currency}:${day}`
    const rate = asked.get(key) ?? findRateToEur(supabase, currency, day)
    asked.set(key, rate)
    return rate
  }

  return async (from: string, to: string, date: string): Promise<number | null> => {
    if (from === to) return 1
    const day = rateDay(date, new Date())
    const [fromRate, toRate] = await Promise.all([rateToEur(from, day), rateToEur(to, day)])
    return (fromRate && toRate && roundRate(fromRate / toRate)) || null
  }
}

async function findRateToEur(
  supabase: SupabaseClient<Database>,
  currency: string,
  day: string
): Promise<number | null> {
  if (currency === "EUR") return 1

  const { data: stored, error: readError } = await supabase
    .from("exchange_rates")
    .select("rate_to_eur")
    .eq("currency", currency)
    .eq("rate_date", day)
    .maybeSingle()
  if (stored) return Number(stored.rate_to_eur)
  if (readError) console.error(`Failed to read the stored ${currency} rate of ${day}:`, readError)

  try {
    const response = await fetchWithTimeout(
      // Without `providers`, v2 blends many central banks' rates.
      `https://api.frankfurter.dev/v2/rate/EUR/${currency}?date=${day}&providers=ECB`
    )
    if (!response.ok) throw new Error(`Frankfurter responded with status ${response.status}`)
    const { date: publishedOn, rate: perEuro }: { date: string; rate: number } = await response.json()
    if (!perEuro) throw new Error("Frankfurter has no such rate")

    const rate = roundRate(1 / perEuro)
    if (isFinalRate(day, publishedOn, new Date())) {
      const { error } = await supabase.from("exchange_rates").insert({ currency, rate_date: day, rate_to_eur: rate })
      // 23505: someone else just stored the same rate.
      if (error && error.code !== "23505") console.error(`Failed to store the ${currency} rate of ${day}:`, error)
    }
    return rate
  } catch (error) {
    console.error(`No exchange rate for ${currency} on ${day}:`, error)
    return null
  }
}
