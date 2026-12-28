// Exchange rates. Converting an amount with one is in money.ts.

import { fetchWithTimeout } from "@/lib/fetch-with-timeout"

const FALLBACK_RATES_TO_EUR: Record<string, number> = {
  EUR: 1.0,
  BRL: 0.17, // 1 BRL ≈ 0.17 EUR (fallback only)
  USD: 0.92, // 1 USD ≈ 0.92 EUR (fallback only)
  GBP: 1.17, // 1 GBP ≈ 1.17 EUR (fallback only)
  CHF: 1.05, // 1 CHF ≈ 1.05 EUR (fallback only)
  JPY: 0.0062, // 1 JPY ≈ 0.0062 EUR (fallback only)
  CAD: 0.65, // 1 CAD ≈ 0.65 EUR (fallback only)
}

/** A rate in the 6 decimals of the database: DECIMAL(12, 6). */
export function roundRate(rate: number): number {
  return +rate.toFixed(6)
}

export interface ConversionRate {
  rate: number
  /**
   * The rate is an estimate from FALLBACK_RATES_TO_EUR, because the real one
   * couldn't be had. Tell the person when an expense is saved with it.
   */
  isFallback: boolean
}

/**
 * The rate from a currency into the household's base currency on a date, through
 * /api/exchange-rates. Null when there is no rate, and at least one of the
 * currencies has no fallback: then nothing can be converted, or saved. See {@link noRateMessage}.
 */
export async function fetchConversionRate(
  fromCurrency: string,
  baseCurrency: string,
  date: string
): Promise<ConversionRate | null> {
  if (fromCurrency === baseCurrency) return { rate: 1, isFallback: false }

  try {
    const response = await fetchWithTimeout(
      `/api/exchange-rates?currency=${fromCurrency}&base=${baseCurrency}&date=${date}`
    )
    if (!response.ok) throw new Error(`API responded with status ${response.status}`)
    const answer: { base?: string; rate: number | null } = await response.json()
    // The route from before `base` (while a deploy spreads, or after a rollback)
    // ignores it and answers with the rate to EUR.
    if (answer.rate && answer.base === baseCurrency) return { rate: answer.rate, isFallback: false }
  } catch (error) {
    console.error("Failed to fetch exchange rate from API:", error)
  }

  // NaN when a currency isn't listed.
  const fallback = roundRate(FALLBACK_RATES_TO_EUR[fromCurrency] / FALLBACK_RATES_TO_EUR[baseCurrency])
  return fallback ? { rate: fallback, isFallback: true } : null
}

/** What the person sees when an expense can't be saved for lack of a rate. */
export function noRateMessage(fromCurrency: string, baseCurrency: string): string {
  return `Not saved: there is no exchange rate from ${fromCurrency} to ${baseCurrency}. Try again later, or enter the amount in ${baseCurrency}.`
}
