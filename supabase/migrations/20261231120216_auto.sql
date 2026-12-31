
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


