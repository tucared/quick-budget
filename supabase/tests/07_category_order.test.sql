-- The category order, saved as a signed-in member, and the owner of an allowance.
-- Everything is rolled back.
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

INSERT INTO categories (id, household_id, name, icon, exclude_from_budget_total) VALUES
  ('a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-000000000000', 'Groceries', '🛒', FALSE),
  ('a0000000-0000-0000-0000-00000000000d', 'a0000000-0000-0000-0000-000000000000', 'Dining', '🍽️', FALSE),
  ('a0000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-000000000000', 'New', '🆕', FALSE),
  ('a0000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000000', 'Allowance', '🎨', TRUE),
  ('a0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-000000000000', 'Second allowance', '🎨', TRUE),
  ('b0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000000', 'Of B', '🛒', FALSE);

SELECT throws_ok($$UPDATE categories SET owner_id = 'a0000000-0000-0000-0000-000000000001' WHERE name = 'New'$$,
  '23514', NULL, 'a shared category has no owner');
UPDATE categories SET owner_id = 'a0000000-0000-0000-0000-000000000001' WHERE name = 'Allowance';
SELECT throws_ok($$UPDATE categories SET owner_id = 'a0000000-0000-0000-0000-000000000001' WHERE name = 'Second allowance'$$,
  '23505', NULL, 'a member has one allowance at most');

CREATE FUNCTION pg_temp.placed() RETURNS TEXT LANGUAGE sql AS $$
  SELECT string_agg(name || ' ' || position, ', ' ORDER BY position) FROM categories WHERE position IS NOT NULL
$$;
CREATE FUNCTION pg_temp.save(VARIADIC ids UUID[]) RETURNS VOID LANGUAGE sql AS $$
  SELECT save_category_order('a0000000-0000-0000-0000-000000000000', ids)
$$;

SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-00000000000d');
SELECT is(pg_temp.placed(), 'Groceries 1, Dining 2, New 3', 'save places the categories in the order given');

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000d', 'a0000000-0000-0000-0000-00000000000c');
SELECT is(pg_temp.placed(), 'Dining 1, Groceries 2, New 3', 'and again in another order');

UPDATE categories SET is_active = FALSE WHERE name = 'Groceries';
SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-00000000000d');
SELECT is(pg_temp.placed(), 'New 1, Groceries 2, Dining 3', 'a category not listed stays where it is');

INSERT INTO tricount_links (household_id, public_identifier_token, default_category_id)
  VALUES ('a0000000-0000-0000-0000-000000000000', 'token', 'a0000000-0000-0000-0000-00000000000f');
SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-00000000000d');
SELECT is(pg_temp.placed(), 'Groceries 1, Dining 2', 'the Tricount category gets no place');

SELECT throws_ok($$SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000e')$$,
  'Not a shared category of the household');
SELECT throws_ok($$SELECT pg_temp.save('b0000000-0000-0000-0000-00000000000c')$$,
  'Not a shared category of the household');

SELECT * FROM finish();
ROLLBACK;
