-- A budget update writes, broadcasts and reads less. Three parts: the broadcast of
-- the monthly target, save_budget, and the budget_summary view.

-- 1. Broadcast of the monthly target. By hand: db diff doesn't see the private schema.
--
-- A changed monthly target reaches the household's open budget pages. It goes out
-- on the topic of budget_allocations: those pages listen to it already, and its
-- realtime.messages policy exists. So tabs from before this release get it too.
--
-- Until now a target arrived only by luck: save_budget rewrote every allocation,
-- changed or not, and those were broadcast. It no longer does.

-- As before, with an optional trigger argument: the table whose topic to use.
CREATE OR REPLACE FUNCTION private.broadcast_household_table_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  hh UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    hh := OLD.household_id;
  ELSE
    hh := NEW.household_id;
  END IF;
  PERFORM realtime.broadcast_changes(
    COALESCE(TG_ARGV[0], TG_TABLE_NAME) || '_household_' || hh::text,
    TG_OP,
    TG_OP,
    TG_TABLE_NAME,
    TG_TABLE_SCHEMA,
    NEW,
    OLD
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE EXECUTE ON FUNCTION private.broadcast_household_table_changes() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER monthly_budget_targets_broadcast_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.monthly_budget_targets
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_household_table_changes('budget_allocations');

-- 2. save_budget writes only what changed. Generated from supabase/schemas/05_rpcs.sql.

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.save_budget(p_household_id uuid, p_budget_month date, p_allocations jsonb, p_target_amount numeric DEFAULT NULL::numeric, p_clear_target boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_alloc JSONB;
  v_category_id UUID;
  v_amount DECIMAL(12, 2);
  v_upserted_category_ids UUID[] := '{}';
BEGIN
  -- Validate input: allocations array must exist (may be empty when only
  -- touching the target).
  IF p_allocations IS NULL THEN
    RAISE EXCEPTION 'Allocations array must not be null';
  END IF;

  -- Lock existing rows for this household/month to prevent concurrent edits
  PERFORM 1 FROM budget_allocations
  WHERE household_id = p_household_id AND budget_month = p_budget_month
  FOR UPDATE;

  -- Validate no negative amounts
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_allocations) AS elem
    WHERE (elem->>'amount')::DECIMAL < 0
  ) THEN
    RAISE EXCEPTION 'Allocation amounts must not be negative';
  END IF;

  -- Every category being allocated to must belong to the household (the FK
  -- alone would accept another household's category id). Zeroed-out entries
  -- are exempt — they only drive the household-scoped DELETE below.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_allocations) AS elem
    WHERE (elem->>'amount')::DECIMAL > 0
      AND NOT EXISTS (
        SELECT 1 FROM categories c
        WHERE c.id = (elem->>'category_id')::UUID
          AND c.household_id = p_household_id
      )
  ) THEN
    RAISE EXCEPTION 'Category does not belong to household';
  END IF;

  -- Process each allocation
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
  LOOP
    v_category_id := (v_alloc->>'category_id')::UUID;
    v_amount := (v_alloc->>'amount')::DECIMAL(12, 2);

    IF v_amount > 0 THEN
      INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount, currency)
      VALUES (p_household_id, v_category_id, p_budget_month, v_amount, 'EUR')
      ON CONFLICT (household_id, category_id, budget_month)
      DO UPDATE SET allocated_amount = EXCLUDED.allocated_amount
      -- The form sends every category. An unchanged one is not written: each row
      -- written is broadcast to the household.
      WHERE budget_allocations.allocated_amount <> EXCLUDED.allocated_amount;

      v_upserted_category_ids := v_upserted_category_ids || v_category_id;
    END IF;
  END LOOP;

  -- Delete allocations for categories that were zeroed out (sent with amount=0 or not in upserted list)
  DELETE FROM budget_allocations
  WHERE household_id = p_household_id
    AND budget_month = p_budget_month
    AND category_id = ANY(
      SELECT (elem->>'category_id')::UUID
      FROM jsonb_array_elements(p_allocations) AS elem
      WHERE (elem->>'amount')::DECIMAL <= 0
    );

  -- Monthly target: clear, upsert, or leave untouched.
  IF p_clear_target THEN
    DELETE FROM monthly_budget_targets
    WHERE household_id = p_household_id
      AND budget_month = p_budget_month;
  ELSIF p_target_amount IS NOT NULL THEN
    IF p_target_amount <= 0 THEN
      RAISE EXCEPTION 'Target amount must be positive';
    END IF;

    INSERT INTO monthly_budget_targets (household_id, budget_month, target_amount, currency)
    VALUES (p_household_id, p_budget_month, p_target_amount, 'EUR')
    ON CONFLICT (household_id, budget_month)
    DO UPDATE SET target_amount = EXCLUDED.target_amount, updated_at = NOW()
    WHERE monthly_budget_targets.target_amount <> EXCLUDED.target_amount;
  END IF;
END;
$function$
;



-- 3. budget_summary. By hand: views are not in supabase/schemas/ (see the supabase-schema-flow skill).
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
