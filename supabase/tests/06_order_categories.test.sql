-- The household's own order of its categories, as every screen gets it.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO public.households (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'A'),
  ('b0000000-0000-0000-0000-000000000000', 'B');
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'member-a@test.invalid');
UPDATE public.users SET household_id = 'a0000000-0000-0000-0000-000000000000'
  WHERE id = 'a0000000-0000-0000-0000-000000000001';

INSERT INTO categories (id, household_id, name, icon, exclude_from_budget_total, is_active) VALUES
  ('a0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-000000000000', 'Allowance', '🎨', TRUE, TRUE),
  ('a0000000-0000-0000-0000-00000000000d', 'a0000000-0000-0000-0000-000000000000', 'Dining', '🍽️', FALSE, TRUE),
  ('a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-000000000000', 'Groceries', '🛒', FALSE, TRUE),
  ('a0000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000000', 'Trips', '🏕️', FALSE, TRUE),
  ('a0000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-000000000000', 'Old', '📦', FALSE, FALSE),
  ('b0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000000', 'Of B', '🛒', FALSE, TRUE);

CREATE FUNCTION pg_temp.listed() RETURNS TEXT LANGUAGE sql AS $$
  SELECT string_agg(c->>'name', ', ' ORDER BY n)
  FROM jsonb_array_elements(get_expenses_and_categories('recent')->'categories') WITH ORDINALITY AS list(c, n)
$$;

SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

SELECT is(pg_temp.listed(), 'Dining, Groceries, Trips, Allowance', 'without an order: by name, allowances last');

SELECT order_categories(ARRAY[
  'a0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-00000000000d'
]::UUID[]);
SELECT is(pg_temp.listed(), 'Groceries, Dining, Trips, Allowance',
  'in the household''s order: one without a place comes last, and allowances stay after the shared ones');

SELECT throws_ok(
  $$SELECT order_categories(ARRAY['a0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-00000000000c']::UUID[])$$,
  'Every category must be listed once, and belong to the household');
SELECT throws_ok(
  $$SELECT order_categories(ARRAY['a0000000-0000-0000-0000-00000000000d', 'a0000000-0000-0000-0000-00000000000d']::UUID[])$$,
  'Every category must be listed once, and belong to the household');
SELECT is(pg_temp.listed(), 'Groceries, Dining, Trips, Allowance', 'a refused order changes nothing');

SELECT * FROM finish();
ROLLBACK;
