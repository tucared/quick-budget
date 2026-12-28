-- Hand-authored: `supabase db diff` leaves out function grants, so the generated
-- 20261228105935_auto.sql lets everyone call these functions. These are the grants
-- declared in supabase/schemas/05_rpcs.sql.
REVOKE EXECUTE ON FUNCTION public.add_money(UUID, DATE, UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.add_money(UUID, DATE, UUID, JSONB) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.order_categories(UUID[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.order_categories(UUID[]) TO authenticated;
