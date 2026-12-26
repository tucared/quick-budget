import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase'
import { verifyAccessToken } from '@/lib/server/jwt-verify'
import { createRateLookup } from '@/lib/server/exchange-rates'
import { createRateLimiter, rateLimitResponse } from '@/lib/rate-limit'
import { isValidIsoDate } from '@/lib/date-utils'

// 20 requests per user per minute — generous for normal use,
// but prevents runaway loops from hammering Frankfurter.
const rateLimiter = createRateLimiter({ maxRequests: 20, windowMs: 60_000 })

/**
 * GET /api/exchange-rates?currency=BRL&base=GBP&date=2024-01-15
 *
 * Answers { base, rate }: what one unit of `currency` is worth in `base`, or a
 * null rate when there is none.
 *
 * A tab from before `base` leaves it out, asks for each currency's rate to EUR,
 * and divides them. For that tab, no rate must stay a null and not become an
 * error, for which it would use 1:1. Once no such tab can be open any more,
 * `base` can be required.
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const currency = searchParams.get('currency')
    const base = searchParams.get('base') ?? 'EUR'
    const date = searchParams.get('date') ?? ''

    if (!currency) {
      return NextResponse.json(
        { error: 'Currency parameter is required' },
        { status: 400 }
      )
    }

    // Validate currency format (3 uppercase letters)
    if (![currency, base].every((code) => /^[A-Z]{3}$/.test(code))) {
      return NextResponse.json(
        { error: 'Currency and base must be 3-letter ISO codes (e.g., BRL, USD)' },
        { status: 400 }
      )
    }

    if (!isValidIsoDate(date)) {
      return NextResponse.json(
        { error: 'Date must be a valid date in YYYY-MM-DD format' },
        { status: 400 }
      )
    }

    const supabase = await createServerSupabaseClient()

    // Authenticate via local JWKS verification (no network round-trip). This
    // route only needs a valid authenticated user, not a household, so verify
    // the access token directly rather than via getServerUser (which also
    // requires the household_id claim and would 401 — then silently fall back
    // to a hardcoded rate — for a valid session that lacks it).
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const verdict = await verifyAccessToken(session?.access_token)
    if (!verdict.ok) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      )
    }

    // Rate-limit by authenticated user ID
    const limited = rateLimitResponse(rateLimiter, verdict.claims.sub)
    if (limited) return limited

    return NextResponse.json({ base, rate: await createRateLookup(supabase)(currency, base, date) })
  } catch (error) {
    console.error('Exchange rate API error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch exchange rate' },
      { status: 500 }
    )
  }
}
