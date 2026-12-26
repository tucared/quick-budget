-- Hand-authored: `supabase db diff` leaves out function grants, so the generated
-- migration before this one lets everyone call save_tricount_entry. These are the
-- ones declared in supabase/schemas/05_rpcs.sql.
REVOKE EXECUTE ON FUNCTION public.save_tricount_entry(UUID, BIGINT, TEXT, DATE, TEXT, DECIMAL, TEXT, DECIMAL, DECIMAL, DECIMAL, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_tricount_entry(UUID, BIGINT, TEXT, DATE, TEXT, DECIMAL, TEXT, DECIMAL, DECIMAL, DECIMAL, TEXT) TO authenticated;
