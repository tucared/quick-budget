-- Changing a budget never loses or creates money.
--
-- Runs the four functions behind the budget page as a signed-in member, and
-- compares the whole month after each one. Everything is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- ---------------------------------------------------------------------------
-- Household A with two shared categories and an allowance; B owns one category
-- ---------------------------------------------------------------------------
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

-- February must never move: the tests only touch January.
INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c', '2020-02-01', 77),
  ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000d', '2020-02-01', 88);
INSERT INTO monthly_budget_targets (household_id, budget_month, target_amount) VALUES
  ('a0000000-0000-0000-0000-000000000000', '2020-02-01', 999);

-- January as one line, for example 'Allowance 50.00, Dining 100.00, Groceries 300.00'.
CREATE FUNCTION pg_temp.january() RETURNS TEXT LANGUAGE sql AS $$
  SELECT string_agg(c.name || ' ' || ba.allocated_amount, ', ' ORDER BY c.name)
  FROM budget_allocations ba JOIN categories c ON c.id = ba.category_id
  WHERE ba.budget_month = '2020-01-01'
$$;

-- Short names for the calls below. g = Groceries, d = Dining, a = allowance, b = B's category.
CREATE FUNCTION pg_temp.cat(k TEXT) RETURNS UUID LANGUAGE sql AS $$
  SELECT (CASE k WHEN 'g' THEN 'a0000000-0000-0000-0000-00000000000c'
                 WHEN 'd' THEN 'a0000000-0000-0000-0000-00000000000d'
                 WHEN 'a' THEN 'a0000000-0000-0000-0000-00000000000e'
                 WHEN 'b' THEN 'b0000000-0000-0000-0000-00000000000c' END)::uuid
$$;
CREATE FUNCTION pg_temp.save(amounts JSONB, target NUMERIC DEFAULT NULL, clear_target BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE sql AS $$
  SELECT save_budget('a0000000-0000-0000-0000-000000000000', '2020-01-01',
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('category_id', pg_temp.cat(key), 'amount', value)), '[]')
     FROM jsonb_each(amounts)), target, clear_target)
$$;
CREATE FUNCTION pg_temp.rebalance(source TEXT, dest TEXT, amount NUMERIC) RETURNS VOID LANGUAGE sql AS $$
  SELECT rebalance_budget('a0000000-0000-0000-0000-000000000000', '2020-01-01', pg_temp.cat(source), pg_temp.cat(dest), amount)
$$;
CREATE FUNCTION pg_temp.allocate(dest TEXT, amount NUMERIC) RETURNS VOID LANGUAGE sql AS $$
  SELECT allocate_from_unallocated('a0000000-0000-0000-0000-000000000000', '2020-01-01', pg_temp.cat(dest), amount)
$$;
CREATE FUNCTION pg_temp.top_up(dest TEXT, amount NUMERIC) RETURNS VOID LANGUAGE sql AS $$
  SELECT top_up_budget('a0000000-0000-0000-0000-000000000000', '2020-01-01', pg_temp.cat(dest), amount)
$$;

-- Act as the member from here on.
SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- Save budget
-- ---------------------------------------------------------------------------
SELECT pg_temp.save('{"g": 300, "d": 100, "a": 50}', 500);
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 100.00, Groceries 300.00', 'save stores each amount');
SELECT is((SELECT target_amount FROM monthly_budget_targets WHERE budget_month = '2020-01-01'), 500.00,
  'save stores the monthly target');

SELECT throws_ok($$SELECT pg_temp.save('{"g": -1}')$$, 'Allocation amounts must not be negative');
SELECT throws_ok($$SELECT pg_temp.save('{"b": 10}')$$, 'Category does not belong to household');

-- ---------------------------------------------------------------------------
-- What is broadcast: a row that didn't change is not
-- ---------------------------------------------------------------------------
-- Runs a statement as the member, and lists the topics it was broadcast on.
CREATE FUNCTION pg_temp.broadcasts(statement TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  topics TEXT;
BEGIN
  SET LOCAL ROLE postgres;
  DELETE FROM realtime.messages;
  SET LOCAL ROLE authenticated;
  EXECUTE statement;
  SET LOCAL ROLE postgres;
  SELECT string_agg(topic, ', ') INTO topics FROM realtime.messages;
  SET LOCAL ROLE authenticated;
  RETURN topics;
END $$;

SELECT is(pg_temp.broadcasts($$SELECT pg_temp.save('{"g": 300, "d": 100, "a": 50}', 500)$$), NULL,
  'saving the same budget broadcasts nothing');
SELECT is(pg_temp.broadcasts($$SELECT pg_temp.save('{"g": 301, "d": 100, "a": 50}', 500)$$),
  'budget_allocations_household_a0000000-0000-0000-0000-000000000000', 'one changed category is one broadcast');
SELECT is(pg_temp.broadcasts($$SELECT pg_temp.save('{"g": 301, "d": 100, "a": 50}', 501)$$),
  'budget_allocations_household_a0000000-0000-0000-0000-000000000000', 'a changed target goes out on the same topic');
SELECT is(pg_temp.broadcasts($$SELECT pg_temp.save('{}', NULL, TRUE)$$),
  'budget_allocations_household_a0000000-0000-0000-0000-000000000000', 'and so does a cleared one');
SELECT is(pg_temp.broadcasts($$SELECT pg_temp.save('{}', 500)$$),
  'budget_allocations_household_a0000000-0000-0000-0000-000000000000', 'and a first one');
SELECT pg_temp.save('{"g": 300, "d": 100, "a": 50}', 500);

-- ---------------------------------------------------------------------------
-- Rebalance: one category's loss is exactly the other's gain
-- ---------------------------------------------------------------------------
SELECT pg_temp.rebalance('g', 'd', 50.25);
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 150.25, Groceries 249.75', 'rebalance moves the exact amount');

SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'd', 249.76)$$, 'Transfer would result in negative source allocation');
SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'd', 0)$$, 'Transfer amount must be positive');
SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'd', -5)$$, 'Transfer amount must be positive');
SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'g', 5)$$, 'Source and destination must be different');
SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'b', 5)$$, 'Category does not belong to household');
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 150.25, Groceries 249.75', 'a refused rebalance changes nothing');

SELECT pg_temp.rebalance('g', 'd', 249.75);
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 400.00', 'moving everything empties the source');
SELECT pg_temp.rebalance('d', 'g', 300);
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 100.00, Groceries 300.00', 'and it can be moved back');

-- ---------------------------------------------------------------------------
-- Allocate from the unallocated pool: 500 - 300 - 100 = 100, allowance not counted
-- ---------------------------------------------------------------------------
SELECT throws_ok($$SELECT pg_temp.allocate('d', 100.01)$$, 'Amount exceeds unallocated pool (available: 100.00)');
SELECT throws_ok($$SELECT pg_temp.allocate('d', -5)$$, 'Amount must be positive');
SELECT throws_ok($$SELECT pg_temp.allocate('b', 5)$$, 'Category does not belong to household');
SELECT pg_temp.allocate('d', 100);
SELECT is(pg_temp.january(), 'Allowance 50.00, Dining 200.00, Groceries 300.00', 'the whole pool can be allocated');
SELECT throws_ok($$SELECT pg_temp.allocate('g', 0.01)$$, 'Amount exceeds unallocated pool (available: 0.00)');

-- ---------------------------------------------------------------------------
-- Top up
-- ---------------------------------------------------------------------------
SELECT pg_temp.top_up('a', 12.34);
SELECT is(pg_temp.january(), 'Allowance 62.34, Dining 200.00, Groceries 300.00', 'top up adds the exact amount');
SELECT throws_ok($$SELECT pg_temp.top_up('a', -5)$$, 'Top-up amount must be positive');
SELECT throws_ok($$SELECT pg_temp.top_up('b', 5)$$, 'Category does not belong to household');

-- ---------------------------------------------------------------------------
-- An allowance stands on its own: only a top up or a save changes it
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.target() RETURNS NUMERIC LANGUAGE sql AS $$
  SELECT target_amount FROM monthly_budget_targets WHERE budget_month = '2020-01-01'
$$;
SELECT pg_temp.save('{"g": 300, "d": 100, "a": 50}', 500);
SELECT throws_ok($$SELECT pg_temp.allocate('a', 10)$$, 'An allowance stands on its own');
SELECT throws_ok($$SELECT pg_temp.rebalance('a', 'g', 10)$$, 'An allowance stands on its own');
SELECT throws_ok($$SELECT pg_temp.rebalance('g', 'a', 10)$$, 'An allowance stands on its own');
SELECT pg_temp.top_up('a', 12.34);
SELECT is(pg_temp.january(), 'Allowance 62.34, Dining 100.00, Groceries 300.00', 'a top up raises only the allowance');
SELECT is(pg_temp.target(), 500.00, 'and leaves the target as it was');
SELECT pg_temp.rebalance('g', 'd', 20);
SELECT is(pg_temp.target(), 500.00, 'between shared categories the target stays too');
SELECT pg_temp.save('{"g": 300, "d": 200, "a": 62.34}', 500);

-- ---------------------------------------------------------------------------
-- Spent and remaining, refund included
-- ---------------------------------------------------------------------------
INSERT INTO expenses (household_id, category_id, logged_by_user_id, amount, converted_amount, expense_date)
SELECT 'a0000000-0000-0000-0000-000000000000', pg_temp.cat('g'), 'a0000000-0000-0000-0000-000000000001', v.amount, v.amount, v.day
FROM (VALUES (80.10, DATE '2020-01-01'), (20.00, '2020-01-31'), (-5.10, '2020-01-31'), (999, '2020-02-01')) v(amount, day);
SELECT results_eq(
  $$SELECT allocated_amount, spent_amount, remaining_amount FROM budget_summary
    WHERE budget_month = '2020-01-01' AND category_id = pg_temp.cat('g')$$,
  $$VALUES (300.00::numeric, 95.00::numeric, 205.00::numeric)$$,
  'spent and remaining count the month''s expenses, minus refunds');

SELECT results_eq(
  $$SELECT allocated_amount, spent_amount, remaining_amount, percent_spent FROM budget_summary
    WHERE budget_month = '2020-01-01' AND category_id = pg_temp.cat('d')$$,
  $$VALUES (200.00::numeric, 0::numeric, 200.00::numeric, 0::numeric)$$,
  'a category without expenses has its allocation');
INSERT INTO expenses (household_id, category_id, logged_by_user_id, amount, converted_amount, expense_date)
SELECT 'a0000000-0000-0000-0000-000000000000', pg_temp.cat('d'), 'a0000000-0000-0000-0000-000000000001', 12, 12, '2019-12-31';
SELECT results_eq(
  $$SELECT id, budget_month, allocated_amount, currency, spent_amount, remaining_amount, percent_spent FROM budget_summary
    WHERE budget_month < '2020-01-01' AND household_id = 'a0000000-0000-0000-0000-000000000000'$$,
  $$VALUES (NULL::uuid, DATE '2019-12-01', 0::numeric, 'EUR', 12.00::numeric, -12.00::numeric, 0::numeric)$$,
  'a category with expenses and no allocation is there too, in the month of the last day');

-- ---------------------------------------------------------------------------
-- Saving zero clears one category; other months stay as they were
-- ---------------------------------------------------------------------------
SELECT pg_temp.save('{"d": 0}');
SELECT is(pg_temp.january(), 'Allowance 62.34, Groceries 300.00', 'saving zero removes only that category');
SELECT is((SELECT target_amount FROM monthly_budget_targets WHERE budget_month = '2020-01-01'), 500.00,
  'the target stays when it is not mentioned');
SELECT pg_temp.save('{}', NULL, TRUE);
SELECT is_empty($$SELECT 1 FROM monthly_budget_targets WHERE budget_month = '2020-01-01'$$, 'the target can be cleared');
SELECT is(pg_temp.january(), 'Allowance 62.34, Groceries 300.00', 'clearing the target keeps the allocations');
SELECT results_eq(
  $$SELECT allocated_amount FROM budget_allocations WHERE budget_month = '2020-02-01'
    UNION ALL SELECT target_amount FROM monthly_budget_targets WHERE budget_month = '2020-02-01'
    ORDER BY 1$$,
  $$VALUES (77.00::numeric), (88.00), (999.00)$$,
  'February never moved');

SELECT * FROM finish();
ROLLBACK;
