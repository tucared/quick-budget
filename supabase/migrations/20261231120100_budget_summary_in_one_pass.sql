-- Hand-authored: views are not in supabase/schemas/ (see the supabase-schema-flow skill).
--
-- The same columns and amounts as before, from one pass over the expenses. The
-- old body joined them to every category of the month, and each join read the
-- household's whole history: the expression of the month can't be an index
-- condition, because date_trunc is not leakproof and row level security comes first.
-- A function that takes the month could use a range of dates instead, which can.
--
-- A filter on budget_month reaches both halves of the UNION ALL, because it is a
-- GROUP BY column: keep it there.
CREATE OR REPLACE VIEW public.budget_summary WITH (security_invoker = true) AS
WITH category_months AS (
  SELECT household_id, category_id, budget_month, sum(spent) AS spent
  FROM (
    -- A category with an allocation and no expenses.
    SELECT household_id, category_id, budget_month, 0::numeric AS spent
    FROM public.budget_allocations
    UNION ALL
    -- Without a time zone: a date has none, and the session's would cost time.
    SELECT household_id, category_id, date_trunc('month', expense_date::timestamp)::date, converted_amount
    FROM public.expenses
  ) AS entries
  GROUP BY household_id, category_id, budget_month
)
SELECT ba.id,
  cm.household_id,
  cm.budget_month,
  cm.category_id,
  c.name AS category_name,
  c.icon AS category_icon,
  c.exclude_from_budget_total,
  COALESCE(ba.allocated_amount, 0::numeric) AS allocated_amount,
  COALESCE(ba.currency, 'EUR') AS currency,
  -- Never null, but only COALESCE tells the generated types.
  COALESCE(cm.spent, 0::numeric) AS spent_amount,
  COALESCE(ba.allocated_amount, 0::numeric) - cm.spent AS remaining_amount,
  CASE
    WHEN ba.allocated_amount > 0 THEN cm.spent / ba.allocated_amount * 100
    ELSE 0::numeric
  END AS percent_spent
FROM category_months cm
JOIN public.categories c ON c.id = cm.category_id
LEFT JOIN public.budget_allocations ba
  ON ba.household_id = cm.household_id
  AND ba.category_id = cm.category_id
  AND ba.budget_month = cm.budget_month;

GRANT SELECT ON public.budget_summary TO authenticated;
GRANT SELECT ON public.budget_summary TO service_role;
REVOKE SELECT ON public.budget_summary FROM anon;
