-- Hand-authored: migra drops function grants, and save_budget_template was
-- recreated with another signature.
REVOKE EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL, BOOLEAN) TO authenticated;
