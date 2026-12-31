// Timezone-safe helpers for working with "yyyy-MM-dd" calendar-date strings.
//
// Avoid `parseISO("2026-05-01")` and `new Date("2026-05-01")` for date-only
// strings: both return UTC midnight, which is the previous day in local time
// for users west of UTC. Subsequent .getMonth()/format()/startOfMonth() calls
// then operate in local time and read back the wrong month.

import { format, isSameDay, subDays } from "date-fns"

/**
 * Parse a "yyyy-MM-dd" string into a Date at LOCAL midnight on that calendar
 * date — safe to pass to date-fns format/getDaysInMonth/etc. For "is it
 * today", compare with useToday instead: isToday uses the server's clock in the HTML.
 */
export function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number)
  return new Date(year, month - 1, day)
}

/**
 * Given a "yyyy-MM-dd" string, such as a budget month or today, return the first day of the
 * following month as "yyyy-MM-01". Pure string arithmetic — no Date object,
 * no timezone exposure.
 */
export function nextMonthString(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`
}

/**
 * Extract the "yyyy-MM" prefix from any "yyyy-MM-dd" string. Use with
 * `expense.expense_date.startsWith(monthPrefix(budgetMonth))` to filter rows
 * by month without parsing dates at all.
 */
export function monthPrefix(dateStr: string): string {
  return dateStr.slice(0, 7)
}

/**
 * True when `s` is a real calendar date in "yyyy-MM-dd" form. The shape regex
 * alone accepts impossible dates (e.g. "2024-02-30") that `new Date` silently
 * rolls over, so round-trip through UTC and require the formatted result to
 * match the input.
 */
export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + "T00:00:00Z")
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** What to call a day: "Today", "Yesterday", or its date in a date-fns pattern. */
export function dayLabel(day: string, today: string, pattern: string): string {
  if (day === today) return "Today"
  const date = parseLocalDate(day)
  return isSameDay(date, subDays(parseLocalDate(today), 1)) ? "Yesterday" : format(date, pattern)
}

/** Holds the device's IANA time zone, for the server. Set by TodayProvider. */
export const TIME_ZONE_COOKIE = "time-zone"

/**
 * The calendar date "yyyy-MM-dd" in a time zone. Without one, or when it is no
 * time zone (the cookie is input), the date by this machine's own clock.
 */
export function todayIn(timeZone: string | undefined): string {
  try {
    // Sweden writes dates as yyyy-MM-dd.
    return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date())
  } catch {
    return todayIn(undefined)
  }
}
