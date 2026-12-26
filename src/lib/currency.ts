// Currency conversion utilities

import { fetchWithTimeout } from "@/lib/fetch-with-timeout"

// Currencies the user can pick when logging an expense. Order is preserved
// for the EUR/BRL toggle. Add a new currency here AND in
// FALLBACK_RATES_TO_EUR / CURRENCY_SYMBOLS below.
export const SUPPORTED_CURRENCIES = ["EUR", "BRL"] as const
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number]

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

// European number formatting utilities
// Format: €120 000,99 (space as thousands separator, comma as decimal separator)

// Currency symbol mapping
const CURRENCY_SYMBOLS: Record<string, string> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  BRL: 'R$',
}

/** Like toFixed, but an amount that rounds to zero has no minus sign. */
function toFixedAmount(value: number, decimals: number): string {
  const text = value.toFixed(decimals)
  return Number(text) === 0 ? text.replace('-', '') : text
}

/**
 * Format a number with European style (space as thousands separator, comma as decimal)
 * @param value - The number to format
 * @param decimals - Number of decimal places (default: 2)
 * @returns Formatted number string (e.g., "120 000,99")
 */
export function formatNumber(value: number, decimals: number = 2): string {
  const parts = toFixedAmount(value, decimals).split('.')
  const integerPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const decimalPart = parts[1]
  return decimals > 0 ? `${integerPart},${decimalPart}` : integerPart
}

/**
 * An amount as a spreadsheet reads it: two decimals after a point, with no
 * currency symbol or thousands separator (e.g., "1234.50").
 */
export function toPlainAmount(value: number): string {
  return toFixedAmount(value, 2)
}

/**
 * Format a currency amount with European style
 * @param value - The amount to format
 * @param decimals - Number of decimal places (default: 2)
 * @param currency - The currency code (default: 'EUR')
 * @returns Formatted currency string (e.g., "€120 000,99" or "$120 000,99")
 */
export function formatCurrency(
  value: number,
  decimals: number = 2,
  currency: string = 'EUR'
): string {
  const symbol = CURRENCY_SYMBOLS[currency] || currency
  const formatted = formatNumber(value, decimals)
  return formatted.startsWith('-') ? `-${symbol}${formatted.slice(1)}` : `${symbol}${formatted}`
}
