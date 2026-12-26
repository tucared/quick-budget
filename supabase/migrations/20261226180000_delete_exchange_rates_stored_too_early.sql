-- Data: remove cached rates that may be wrong. A rate asked for before that
-- day's publication was the one of the publication before, but was stored for
-- good. Which rows have that can't be seen: these are all the rows stored
-- before it was certain, by the same two days as isFinalRate in
-- src/lib/server/exchange-rates.ts.
--
-- The rates of a weekend go too: the Tricount sync stored them, but a weekend
-- uses Friday's now, so nothing reads them any more.
--
-- Safe: the table is a cache. A deleted rate, right or wrong, is fetched again
-- when an expense or a sync next needs it. Expenses keep the rate they have.
DELETE FROM public.exchange_rates
WHERE created_at < (rate_date + 2)::timestamp AT TIME ZONE 'UTC'
  OR EXTRACT(ISODOW FROM rate_date) > 5;
