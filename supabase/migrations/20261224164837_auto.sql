
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.allocate_from_unallocated(p_household_id uuid, p_budget_month date, p_category_id uuid, p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_target DECIMAL(12, 2);
  v_sum_regular DECIMAL(12, 2);
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  -- The destination category must belong to the household (the FK alone
  -- would accept another household's category id).
  IF NOT EXISTS (
    SELECT 1 FROM categories c
    WHERE c.id = p_category_id AND c.household_id = p_household_id
  ) THEN
    RAISE EXCEPTION 'Category does not belong to household';
  END IF;

  -- Lock the target row to serialise concurrent allocations.
  SELECT target_amount INTO v_target
  FROM monthly_budget_targets
  WHERE household_id = p_household_id
    AND budget_month = p_budget_month
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No monthly target set for this household/month';
  END IF;

  -- Sum current regular allocations (exclude allowances).
  SELECT COALESCE(SUM(ba.allocated_amount), 0)
  INTO v_sum_regular
  FROM budget_allocations ba
  JOIN categories c ON c.id = ba.category_id
  WHERE ba.household_id = p_household_id
    AND ba.budget_month = p_budget_month
    AND c.exclude_from_budget_total = FALSE;

  IF v_sum_regular + p_amount > v_target THEN
    RAISE EXCEPTION 'Amount exceeds unallocated pool (available: %)', v_target - v_sum_regular;
  END IF;

  -- Upsert: create or increase allocation for the destination category.
  INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount, currency)
  VALUES (p_household_id, p_category_id, p_budget_month, p_amount, 'EUR')
  ON CONFLICT (household_id, category_id, budget_month)
  DO UPDATE SET allocated_amount = budget_allocations.allocated_amount + p_amount;

  UPDATE monthly_budget_targets t
  SET target_amount = t.target_amount - p_amount
  FROM categories c
  WHERE c.id = p_category_id
    AND c.exclude_from_budget_total
    AND t.household_id = p_household_id
    AND t.budget_month = p_budget_month;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.rebalance_budget(p_household_id uuid, p_budget_month date, p_source_category_id uuid, p_dest_category_id uuid, p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_source_allocated DECIMAL(12, 2);
  v_source_is_allowance BOOLEAN;
  v_dest_is_allowance BOOLEAN;
BEGIN
  -- Validate amount
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be positive';
  END IF;

  IF p_source_category_id = p_dest_category_id THEN
    RAISE EXCEPTION 'Source and destination must be different';
  END IF;

  -- Both categories must belong to the household. The FK alone would accept
  -- another household's category id (SECURITY INVOKER + RLS on categories
  -- makes foreign rows invisible, so this also rejects forged household ids).
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[p_source_category_id, p_dest_category_id]) AS cid
    WHERE NOT EXISTS (
      SELECT 1 FROM categories c WHERE c.id = cid AND c.household_id = p_household_id
    )
  ) THEN
    RAISE EXCEPTION 'Category does not belong to household';
  END IF;

  -- Get current source allocation and lock the row
  SELECT allocated_amount INTO v_source_allocated
  FROM budget_allocations
  WHERE household_id = p_household_id
    AND category_id = p_source_category_id
    AND budget_month = p_budget_month
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source budget allocation not found';
  END IF;

  -- Guard against negative resulting allocation
  IF v_source_allocated - p_amount < 0 THEN
    RAISE EXCEPTION 'Transfer would result in negative source allocation';
  END IF;

  -- Update or delete source depending on remaining amount
  IF v_source_allocated - p_amount = 0 THEN
    DELETE FROM budget_allocations
    WHERE household_id = p_household_id
      AND category_id = p_source_category_id
      AND budget_month = p_budget_month;
  ELSE
    UPDATE budget_allocations
    SET allocated_amount = allocated_amount - p_amount
    WHERE household_id = p_household_id
      AND category_id = p_source_category_id
      AND budget_month = p_budget_month;
  END IF;

  -- Upsert destination (add)
  INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount, currency)
  VALUES (p_household_id, p_dest_category_id, p_budget_month, p_amount, 'EUR')
  ON CONFLICT (household_id, category_id, budget_month)
  DO UPDATE SET allocated_amount = budget_allocations.allocated_amount + p_amount;

  -- Money that crosses between the shared pool and an allowance takes its part
  -- of the monthly target along (no-op when the month has no target).
  SELECT exclude_from_budget_total INTO v_source_is_allowance
  FROM categories WHERE id = p_source_category_id;
  SELECT exclude_from_budget_total INTO v_dest_is_allowance
  FROM categories WHERE id = p_dest_category_id;

  IF v_source_is_allowance <> v_dest_is_allowance THEN
    UPDATE monthly_budget_targets
    SET target_amount = target_amount
      + CASE WHEN v_dest_is_allowance THEN -p_amount ELSE p_amount END
    WHERE household_id = p_household_id
      AND budget_month = p_budget_month;
  END IF;
END;
$function$
;

grant insert on table "public"."exchange_rates" to "authenticated";


