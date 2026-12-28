
alter table "public"."categories" add column "sort_order" integer;

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.add_money(p_household_id uuid, p_budget_month date, p_category_id uuid, p_sources jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_source JSONB;
  v_source_id UUID;
  v_amount DECIMAL(12, 2);
  v_has_target BOOLEAN;
BEGIN
  IF COALESCE(jsonb_array_length(p_sources), 0) = 0 THEN
    RAISE EXCEPTION 'Pick at least one source';
  END IF;

  -- Two people adding money at once take turns. The target first, as
  -- allocate_from_unallocated does, then the allocations in one order: locked
  -- source by source, two calls could each hold what the other needs.
  PERFORM 1 FROM monthly_budget_targets
  WHERE household_id = p_household_id AND budget_month = p_budget_month
  FOR UPDATE;
  v_has_target := FOUND;

  PERFORM 1 FROM budget_allocations
  WHERE household_id = p_household_id AND budget_month = p_budget_month
  ORDER BY category_id
  FOR UPDATE;

  FOR v_source IN SELECT * FROM jsonb_array_elements(p_sources)
  LOOP
    v_source_id := (v_source->>'category_id')::UUID;
    v_amount := (v_source->>'amount')::DECIMAL(12, 2);

    IF v_source_id IS NOT NULL THEN
      PERFORM rebalance_budget(p_household_id, p_budget_month, v_source_id, p_category_id, v_amount);
    ELSIF v_has_target THEN
      PERFORM allocate_from_unallocated(p_household_id, p_budget_month, p_category_id, v_amount);
    ELSE
      PERFORM top_up_budget(p_household_id, p_budget_month, p_category_id, v_amount);
    END IF;
  END LOOP;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.order_categories(p_category_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_updated INT;
BEGIN
  UPDATE categories c
  SET sort_order = listed.position
  FROM unnest(p_category_ids) WITH ORDINALITY AS listed(id, position)
  WHERE c.id = listed.id;

  -- RLS hides another household's categories, and an id listed twice counts once.
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> COALESCE(cardinality(p_category_ids), 0) THEN
    RAISE EXCEPTION 'Every category must be listed once, and belong to the household';
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_expenses_and_categories(p_mode text, p_limit integer DEFAULT 30, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_expenses JSONB;
  v_categories JSONB;
BEGIN
  IF p_mode = 'recent' THEN
    SELECT COALESCE(
      jsonb_agg(to_jsonb(e) ORDER BY e.expense_date DESC, e.created_at DESC),
      '[]'::jsonb
    )
    INTO v_expenses
    FROM (
      SELECT *
      FROM expenses
      ORDER BY expense_date DESC, created_at DESC
      LIMIT p_limit
    ) e;
  ELSIF p_mode = 'monthly' THEN
    IF p_month IS NULL THEN
      RAISE EXCEPTION 'p_month is required when p_mode = ''monthly''';
    END IF;
    SELECT COALESCE(
      jsonb_agg(to_jsonb(e) ORDER BY e.expense_date ASC),
      '[]'::jsonb
    )
    INTO v_expenses
    FROM expenses e
    WHERE e.expense_date >= p_month
      AND e.expense_date < (p_month + INTERVAL '1 month')::date;
  ELSE
    RAISE EXCEPTION 'p_mode must be ''recent'' or ''monthly''';
  END IF;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(c) ORDER BY c.exclude_from_budget_total, c.sort_order NULLS LAST, c.name),
    '[]'::jsonb
  )
  INTO v_categories
  FROM categories c
  WHERE c.is_active = TRUE;

  RETURN jsonb_build_object(
    'expenses', v_expenses,
    'categories', v_categories
  );
END;
$function$
;


