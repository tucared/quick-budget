
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.save_expense(p_household_id uuid, p_expense_date date, p_is_cash boolean, p_currency text, p_converted_currency text, p_exchange_rate numeric, p_parts jsonb, p_expense_ids uuid[] DEFAULT '{}'::uuid[], p_description text DEFAULT NULL::text)
 RETURNS SETOF public.expenses
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_parts INT := COALESCE(jsonb_array_length(p_parts), 0);
  v_group UUID;
  v_part JSONB;
  v_row expenses;
BEGIN
  IF v_parts NOT IN (1, 2) OR cardinality(p_expense_ids) > 2 THEN
    RAISE EXCEPTION 'An expense has one or two parts';
  END IF;

  -- The FK alone would accept another household's category id.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_parts) AS part
    WHERE NOT EXISTS (
      SELECT 1 FROM categories c
      WHERE c.id = (part->>'category_id')::UUID AND c.household_id = p_household_id
    )
  ) THEN
    RAISE EXCEPTION 'Category does not belong to household';
  END IF;

  -- Lock the edited rows. One may be gone: the other member deleted it, or
  -- turned the split into a single expense.
  IF (
    SELECT count(*) FROM (
      SELECT 1 FROM expenses
      WHERE id = ANY(p_expense_ids) AND household_id = p_household_id
      FOR UPDATE
    ) AS locked
  ) <> cardinality(p_expense_ids) THEN
    RAISE EXCEPTION 'Expense no longer exists' USING ERRCODE = 'no_data_found';
  END IF;

  -- The next sync would not undo an edit (see tricount_entry_map), and the app may
  -- not know yet that an expense is synced. src/lib/error-handler.ts matches this
  -- message. A tab from before this release shows its text for the error code.
  IF EXISTS (SELECT 1 FROM tricount_entry_map WHERE expense_id = ANY(p_expense_ids)) THEN
    RAISE EXCEPTION 'Synced expenses can''t be edited' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Two parts share one, a single part gets none. A split keeps the one it has.
  IF v_parts = 2 THEN
    SELECT split_group_id INTO v_group FROM expenses WHERE id = p_expense_ids[1];
    v_group := COALESCE(v_group, gen_random_uuid());
  END IF;

  FOR i IN 1..v_parts LOOP
    v_part := p_parts -> (i - 1);
    IF i <= cardinality(p_expense_ids) THEN
      UPDATE expenses
      SET category_id = (v_part->>'category_id')::UUID,
          amount = (v_part->>'amount')::DECIMAL,
          converted_amount = (v_part->>'converted_amount')::DECIMAL,
          split_group_id = v_group,
          expense_date = p_expense_date,
          is_cash = p_is_cash,
          currency = p_currency,
          converted_currency = p_converted_currency,
          exchange_rate = p_exchange_rate,
          description = p_description
      WHERE id = p_expense_ids[i]
      RETURNING * INTO v_row;
    ELSE
      INSERT INTO expenses (
        household_id, logged_by_user_id, category_id, amount, converted_amount, split_group_id,
        expense_date, is_cash, currency, converted_currency, exchange_rate, description
      ) VALUES (
        p_household_id, auth.uid(), (v_part->>'category_id')::UUID,
        (v_part->>'amount')::DECIMAL, (v_part->>'converted_amount')::DECIMAL, v_group,
        p_expense_date, p_is_cash, p_currency, p_converted_currency, p_exchange_rate, p_description
      )
      RETURNING * INTO v_row;
    END IF;
    RETURN NEXT v_row;
  END LOOP;

  DELETE FROM expenses WHERE id = ANY(p_expense_ids[v_parts + 1:]);
END;
$function$
;


