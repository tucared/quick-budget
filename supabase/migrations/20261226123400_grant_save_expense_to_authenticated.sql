-- Hand-authored: `supabase db diff` leaves out function grants, so the generated
-- 20261226123323_auto.sql lets everyone call save_expense. These are the ones
-- declared in supabase/schemas/05_rpcs.sql.
REVOKE EXECUTE ON FUNCTION public.save_expense(UUID, DATE, BOOLEAN, TEXT, TEXT, DECIMAL, JSONB, UUID[], TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_expense(UUID, DATE, BOOLEAN, TEXT, TEXT, DECIMAL, JSONB, UUID[], TEXT) TO authenticated;
