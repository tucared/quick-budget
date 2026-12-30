
drop function if exists "public"."save_budget_template"(p_household_id uuid, p_amounts jsonb, p_target_amount numeric);

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.save_budget_template(p_household_id uuid, p_amounts jsonb, p_target_amount numeric DEFAULT NULL::numeric, p_clear_target boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_amounts IS NULL THEN
    RAISE EXCEPTION 'Amounts array must not be null';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_amounts) AS elem
    WHERE (elem->>'amount')::DECIMAL < 0
  ) THEN
    RAISE EXCEPTION 'Template amounts must not be negative';
  END IF;

  IF p_target_amount <= 0 THEN
    RAISE EXCEPTION 'Target amount must be positive';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_amounts) AS elem
    WHERE NOT EXISTS (
      SELECT 1 FROM categories c
      WHERE c.id = (elem->>'category_id')::UUID
        AND c.household_id = p_household_id
        AND NOT c.exclude_from_budget_total
    )
  ) THEN
    RAISE EXCEPTION 'Not a shared category of the household';
  END IF;

  UPDATE categories c
  SET template_amount = NULLIF((elem->>'amount')::DECIMAL(12, 2), 0)
  FROM jsonb_array_elements(p_amounts) AS elem
  WHERE c.id = (elem->>'category_id')::UUID
    AND c.household_id = p_household_id;

  IF p_clear_target OR p_target_amount IS NOT NULL THEN
    UPDATE households
    SET template_target_amount = CASE WHEN p_clear_target THEN NULL ELSE p_target_amount END
    WHERE id = p_household_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Household not found';
    END IF;
  END IF;
END;
$function$
;


