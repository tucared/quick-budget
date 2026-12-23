-- DEMO, NEVER MERGE: a migration that errors.
ALTER TABLE public.does_not_exist ADD COLUMN x INT;
