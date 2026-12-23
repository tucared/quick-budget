-- The seeds loaded on top of the migrations: Dev is rebuilt from both, daily.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(1);
SELECT cmp_ok((SELECT count(*) FROM public.expenses), '>', 0::bigint, 'the seeds created expenses');
SELECT * FROM finish();
ROLLBACK;
