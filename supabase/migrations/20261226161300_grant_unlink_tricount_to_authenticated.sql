-- Hand-authored: `supabase db diff` leaves out function grants, so the generated
-- migration before this one lets everyone call unlink_tricount. These are the
-- ones declared in supabase/schemas/05_rpcs.sql.
REVOKE EXECUTE ON FUNCTION public.unlink_tricount(UUID) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unlink_tricount(UUID) TO authenticated;
