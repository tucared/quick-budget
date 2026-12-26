-- Unlinking deletes a link with its ledger rows and synced expenses, and nothing
-- else, or leaves everything.
--
-- Runs unlink_tricount as a signed-in member. Everything is rolled back.
-- One connection can't overlap with itself: that an unlink and a sync take turns
-- is not tested here.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- ---------------------------------------------------------------------------
-- Household A has two links, B has one. Each has an entry with an expense and one
-- without. A also has an expense logged by hand, in the same category.
-- ---------------------------------------------------------------------------
INSERT INTO public.households (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'A'),
  ('b0000000-0000-0000-0000-000000000000', 'B');
INSERT INTO auth.users (id, email) VALUES ('a0000000-0000-0000-0000-000000000001', 'member-a@test.invalid');
UPDATE public.users SET household_id = 'a0000000-0000-0000-0000-000000000000'
  WHERE id = 'a0000000-0000-0000-0000-000000000001';
INSERT INTO categories (id, household_id, name, icon) VALUES
  ('a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-000000000000', 'Tricount', '🧾'),
  ('b0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000000', 'Tricount', '🧾');

CREATE TEMP TABLE links (name TEXT, id UUID, hh UUID, cat UUID);
INSERT INTO links VALUES
  ('trip', 'a0000000-0000-0000-0000-00000000001a', 'a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c'),
  ('flat', 'a0000000-0000-0000-0000-00000000001b', 'a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c'),
  ('of B', 'b0000000-0000-0000-0000-00000000001a', 'b0000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000c');
GRANT SELECT ON links TO authenticated;
INSERT INTO tricount_links (id, household_id, public_identifier_token, title) SELECT id, hh, name, name FROM links;
INSERT INTO expenses (id, household_id, category_id, amount, converted_amount, description)
  SELECT id, hh, cat, 10, 10, name FROM links;
INSERT INTO expenses (household_id, category_id, amount, converted_amount, description) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000c', 10, 10, 'by hand');
INSERT INTO tricount_entry_map (household_id, link_id, tricount_entry_id, expense_id, content_hash, entry_date)
  SELECT hh, id, 1, id, 'hash', DATE '2020-01-15' FROM links
  UNION ALL SELECT hh, id, 2, NULL, 'hash', '2020-01-15' FROM links;

-- What the current person sees, for example 'links: trip; rows: 2 trip; expenses: by hand, trip'.
CREATE FUNCTION pg_temp.stored() RETURNS TEXT LANGUAGE sql AS $$
  SELECT 'links: ' || (SELECT string_agg(title, ', ' ORDER BY title) FROM tricount_links)
    || '; rows: ' || (SELECT string_agg(n || ' ' || title, ', ' ORDER BY title) FROM (
         SELECT l.title, count(*) AS n FROM tricount_entry_map m JOIN tricount_links l ON l.id = m.link_id GROUP BY l.title) r)
    || '; expenses: ' || (SELECT string_agg(description, ', ' ORDER BY description) FROM expenses
         WHERE description IN ('trip', 'flat', 'of B', 'by hand'))
$$;
CREATE FUNCTION pg_temp.unlink(link TEXT) RETURNS VOID LANGUAGE sql AS $$
  SELECT unlink_tricount((SELECT id FROM links WHERE name = link))
$$;

-- Act as the member of A from here on.
SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);

-- ---------------------------------------------------------------------------
-- A failure halfway: the expenses are deleted, then the link is refused
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.refuse() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$;
CREATE TRIGGER refuse BEFORE DELETE ON tricount_links FOR EACH ROW EXECUTE FUNCTION pg_temp.refuse();
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.unlink('trip')$$, 'refused', 'unlinking fails when the link can''t be deleted');
SELECT is(pg_temp.stored(), 'links: flat, trip; rows: 2 flat, 2 trip; expenses: by hand, flat, trip',
  'a failed unlink leaves everything');
RESET ROLE;
DROP TRIGGER refuse ON tricount_links;
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- What goes and what stays
-- ---------------------------------------------------------------------------
SELECT pg_temp.unlink('trip');
SELECT is(pg_temp.stored(), 'links: flat; rows: 2 flat; expenses: by hand, flat',
  'unlinking deletes the link, its ledger rows and its expenses, not another link''s or those logged by hand');

SELECT lives_ok($$SELECT pg_temp.unlink('trip')$$, 'unlinking a link that is already gone is not an error');
SELECT lives_ok($$SELECT pg_temp.unlink('of B')$$, 'unlinking another household''s link does as if it doesn''t exist');

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT unlink_tricount('a0000000-0000-0000-0000-00000000001b')$$, '42501',
  'permission denied for function unlink_tricount', 'a visitor can''t unlink');

RESET ROLE;
SELECT is(pg_temp.stored(), 'links: flat, of B; rows: 2 flat, 2 of B; expenses: by hand, flat, of B',
  'another household''s link, and what a visitor tried to unlink, are untouched');

SELECT * FROM finish();
ROLLBACK;
