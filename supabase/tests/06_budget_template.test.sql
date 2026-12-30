-- The budget template: amounts on the shared categories and a target on the
-- household, saved as a signed-in member. Everything is rolled back.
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
  ('a0000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000000', 'Allowance', '🎨', TRUE),
  ('b0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000000', 'Of B', '🛒', FALSE);

-- The template as one line: the target, then each category with an amount.
CREATE FUNCTION pg_temp.template() RETURNS TEXT LANGUAGE sql AS $$
  SELECT concat_ws(' | ',
    COALESCE((SELECT template_target_amount::text FROM households), 'no target'),
    (SELECT string_agg(name || ' ' || template_amount, ', ' ORDER BY name)
     FROM categories WHERE template_amount IS NOT NULL))
$$;
CREATE FUNCTION pg_temp.save(category TEXT, amount NUMERIC, target NUMERIC DEFAULT NULL, clear_target BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE sql AS $$
  SELECT save_budget_template('a0000000-0000-0000-0000-000000000000',
    jsonb_build_array(jsonb_build_object('category_id', category, 'amount', amount)), target, clear_target)
$$;

SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000c', 300, 500);
SELECT is(pg_temp.template(), '500.00 | Groceries 300.00', 'save stores the amount and the target');

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000d', 100, 600);
SELECT is(pg_temp.template(), '600.00 | Dining 100.00, Groceries 300.00', 'a category not listed keeps its amount');

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000c', 0);
SELECT is(pg_temp.template(), '600.00 | Dining 100.00', '0 removes an amount, no target leaves the target');

SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000d', 100, NULL, TRUE);
SELECT is(pg_temp.template(), 'no target | Dining 100.00', 'clearing removes the target');

SELECT throws_ok($$SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000d', -1)$$,
  'Template amounts must not be negative');
SELECT throws_ok($$SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000d', 1, 0)$$,
  'Target amount must be positive');
SELECT throws_ok($$SELECT pg_temp.save('a0000000-0000-0000-0000-00000000000e', 10)$$,
  'Not a shared category of the household');
SELECT throws_ok($$SELECT pg_temp.save('b0000000-0000-0000-0000-00000000000c', 10)$$,
  'Not a shared category of the household');

-- The policy lets a member update their household, so the grant must hold the rest.
SELECT throws_ok($$UPDATE households SET base_currency = 'GBP'$$, '42501', NULL,
  'a member cannot change the currency');

SELECT * FROM finish();
ROLLBACK;
