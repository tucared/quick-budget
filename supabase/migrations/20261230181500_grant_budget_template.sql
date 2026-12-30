-- Hand-authored: migra tracks neither column privileges nor function grants.

-- Members may set the budget template's target, and nothing else of their
-- household: the policy "Household members can update own household" limits the
-- row, this limits the column.
GRANT UPDATE (template_target_amount) ON public.households TO authenticated;

REVOKE EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL) TO authenticated;
