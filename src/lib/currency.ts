// Currency conversion utilities

import { fetchWithTimeout } from "@/lib/fetch-with-timeout"

// Currencies the user can pick when logging an expense. Order is preserved
// for the EUR/BRL toggle. Add a new currency here AND in
// FALLBACK_RATES_TO_EUR / CURRENCY_SYMBOLS below.
export const SUPPORTED_CURRENCIES = ["EUR", "BRL"] as const
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number]

export const FALLBACK_RATES_TO_EUR: Record<string, number> = {
  EUR: 1.0,
  BRL: 0.17, // 1 BRL ≈ 0.17 EUR (fallback only)
  USD: 0.92, // 1 USD ≈ 0.92 EUR (fallback only)
  GBP: 1.17, // 1 GBP ≈ 1.17 EUR (fallback only)
  CHF: 1.05, // 1 CHF ≈ 1.05 EUR (fallback only)
  JPY: 0.0062, // 1 JPY ≈ 0.0062 EUR (fallback only)
  CAD: 0.65, // 1 CAD ≈ 0.65 EUR (fallback only)
}

interface ExchangeRateResponse {
  currency: string
  date: string
  rate: number
  source: 'cache' | 'api' | 'fixed' | 'fallback'
  cachedAt?: string
}

export interface ExchangeRateResult {
  rate: number
  /**
   * True when the rate is a static hardcoded fallback — either the API route
   * exhausted its real sources (`source: 'fallback'`) or the request itself
   * failed and FALLBACK_RATES_TO_EUR was used. Callers writing the rate to an
   * expense row must surface this rather than silently storing an
   * approximate rate as if it were historical truth.
   */
  isFallback: boolean
}

/**
 * Fetch exchange rate from API (with database caching)
 *
 * Client-side function that goes through the /api/exchange-rates Next.js route,
 * which provides database caching and rate limiting on top of the Frankfurter API.
 */
export async function fetchExchangeRateFromAPI(
  currency: string,
  date?: string
): Promise<ExchangeRateResult> {
  if (currency === 'EUR') {
    return { rate: 1.0, isFallback: false }
  }

  const dateParam = date || new Date().toISOString().split('T')[0]
  const url = `/api/exchange-rates?currency=${currency}&date=${dateParam}`

  try {
    const response = await fetchWithTimeout(url)
    if (!response.ok) {
      throw new Error(`API responded with status ${response.status}`)
    }

    const data: ExchangeRateResponse = await response.json()
    return { rate: data.rate, isFallback: data.source === 'fallback' }
  } catch (error) {
    console.error('Failed to fetch exchange rate from API:', error)
    // Fall back to hardcoded rate
    return { rate: FALLBACK_RATES_TO_EUR[currency] || 1.0, isFallback: true }
  }
}

/**
 * Fetch the conversion rate from `fromCurrency` into a household's
 * `baseCurrency` for a date, as a cross-rate off the EUR-pivoted
 * exchange_rates table: rate(from → base) = rate_to_eur(from) / rate_to_eur(base).
 *
 * Generalizes the old "EUR is always rate 1" shortcut to "the base currency is
 * always rate 1": when `fromCurrency === baseCurrency` no lookup happens. EUR as
 * a *foreign* currency for a non-EUR base resolves a real rate (its EUR leg is 1,
 * the base leg is fetched). `isFallback` is true when either leg fell back to a
 * hardcoded rate.
 */
export async function fetchConversionRate(
  fromCurrency: string,
  baseCurrency: string,
  date?: string
): Promise<ExchangeRateResult> {
  if (fromCurrency === baseCurrency) {
    return { rate: 1.0, isFallback: false }
  }

  const [from, base] = await Promise.all([
    fetchExchangeRateFromAPI(fromCurrency, date),
    fetchExchangeRateFromAPI(baseCurrency, date),
  ])

  // base.rate is rate_to_eur(base) > 0 in every path (EUR=1, cache/api/fallback
  // are all positive), so this division is safe.
  return {
    rate: from.rate / base.rate,
    isFallback: from.isFallback || base.isFallback,
  }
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
