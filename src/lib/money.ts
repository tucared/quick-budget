// The only place where an amount changes form. The app adds, compares and splits
// amounts in whole cents, which are exact. The database stores decimals, so an
// amount is converted once when it comes in (toCents) and once when it goes out
// (toDecimal). Rounding happens in two places, both here: converting a currency,
// and showing an amount without its cents.

declare const unit: unique symbol

/** A whole number of cents. The type keeps it apart from a decimal amount: 12.34 is not Cents. */
export type Cents = number & { readonly [unit]: "cents" }

export const ZERO = 0 as Cents

/** The most an amount input takes: 9 999 999,99. */
export const MAX_TYPED = 999_999_999 as Cents

/** For a number that already counts cents, such as the digits typed in an amount input. */
export function cents(count: number): Cents {
  if (!Number.isSafeInteger(count)) throw new Error(`Not a whole number of cents: ${count}`)
  return (count || 0) as Cents // no -0
}

/** From the database's decimal. Null, as a view can give, is nothing. */
export function toCents(decimal: number | string | null): Cents {
  return cents(Math.round(Number(decimal ?? 0) * 100))
}

/** To the decimal the database takes: exact in its DECIMAL(12, 2). */
export function toDecimal(amount: Cents): number {
  return amount / 100
}

export function sum(amounts: Cents[]): Cents {
  return amounts.reduce((total, amount) => total + amount, 0) as Cents
}

export function minus(a: Cents, b: Cents): Cents {
  return ((a - b) || 0) as Cents
}

export function smallest(...amounts: Cents[]): Cents {
  return Math.min(...amounts) as Cents
}

/** In another currency, to the nearest cent. A refund rounds like the expense it undoes. */
export function convert(amount: Cents, rate: number): Cents {
  return cents(Math.sign(amount) * Math.round(Math.abs(amount) * rate))
}

const NARROW_SPACE = "\u202f"
const grouped = (whole: number) => String(whole).replace(/\B(?=(\d{3})+$)/g, NARROW_SPACE)
const sign = (amount: number) => (amount < 0 ? "−" : "")

/** "1 234,56": for a single expense, and wherever the cents matter. */
export function formatExact(amount: Cents): string {
  const size = Math.abs(amount)
  return `${sign(amount)}${grouped(Math.floor(size / 100))},${String(size % 100).padStart(2, "0")}`
}

/**
 * What is left, without cents. Rounded down, so it never promises more than there
 * is: with formatSpent, which rounds up, the two still add up to a whole plan.
 */
export function formatLeft(amount: Cents): string {
  const whole = Math.floor(amount / 100)
  return sign(whole) + grouped(Math.abs(whole))
}

/** What was spent, without cents. Rounded up: see formatLeft. */
export function formatSpent(amount: Cents): string {
  const whole = Math.ceil(amount / 100)
  return sign(whole) + grouped(Math.abs(whole))
}

/** A round amount to choose, "50", or "12,50" when it has cents. */
export function formatChoice(amount: Cents): string {
  return amount % 100 === 0 ? formatExact(amount).slice(0, -3) : formatExact(amount)
}

/** "1234.56": for a spreadsheet, with nothing it has to guess. */
export function formatPlain(amount: Cents): string {
  return toDecimal(amount).toFixed(2)
}

const SYMBOLS: Record<string, string> = { EUR: "€", USD: "$", GBP: "£", BRL: "R$" }

/** "R$ 93,00": only where the currency isn't obvious. Most amounts are in the base currency, and say nothing. */
export function formatInCurrency(amount: Cents, currency: string): string {
  return `${SYMBOLS[currency] ?? currency}${NARROW_SPACE}${formatExact(amount)}`
}
