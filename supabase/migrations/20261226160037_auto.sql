
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.save_tricount_entry(p_link_id uuid, p_tricount_entry_id bigint, p_content_hash text, p_entry_date date, p_currency text, p_paid_amount numeric, p_base_currency text, p_exchange_rate numeric, p_paid_converted_amount numeric, p_share_converted_amount numeric, p_description text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_link tricount_links;
  v_expense_id UUID;
BEGIN
  SELECT * INTO v_link FROM tricount_links WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tricount link no longer exists' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT expense_id INTO v_expense_id
  FROM tricount_entry_map
  WHERE link_id = p_link_id AND tricount_entry_id = p_tricount_entry_id;

  -- Not for what an outsider paid (0), money received (negative), or an amount
  -- that rounds to 0 in the base currency, which the table would refuse.
  IF p_paid_converted_amount > 0 THEN
    -- The FK alone would accept another household's category id.
    IF NOT EXISTS (
      SELECT 1 FROM categories
      WHERE id = v_link.default_category_id AND household_id = v_link.household_id
    ) THEN
      RAISE EXCEPTION 'Category does not belong to household';
    END IF;

    -- In place: id, created_at and logged_by_user_id stay.
    UPDATE expenses
    SET category_id = v_link.default_category_id,
        amount = p_paid_amount,
        currency = p_currency,
        converted_amount = p_paid_converted_amount,
        converted_currency = p_base_currency,
        exchange_rate = p_exchange_rate,
        expense_date = p_entry_date,
        description = p_description,
        is_cash = FALSE
    WHERE id = v_expense_id;

    IF NOT FOUND THEN
      INSERT INTO expenses (
        household_id, logged_by_user_id, category_id, amount, currency,
        converted_amount, converted_currency, exchange_rate, expense_date, description
      ) VALUES (
        v_link.household_id, auth.uid(), v_link.default_category_id, p_paid_amount, p_currency,
        p_paid_converted_amount, p_base_currency, p_exchange_rate, p_entry_date, p_description
      )
      RETURNING id INTO v_expense_id;
    END IF;
  ELSE
    -- Takes its ledger row along, which is added again below.
    DELETE FROM expenses WHERE id = v_expense_id;
    v_expense_id := NULL;
  END IF;

  INSERT INTO tricount_entry_map (
    household_id, link_id, tricount_entry_id, expense_id, content_hash,
    entry_date, paid_converted_amount, share_converted_amount
  ) VALUES (
    v_link.household_id, p_link_id, p_tricount_entry_id, v_expense_id, p_content_hash,
    p_entry_date, p_paid_converted_amount, p_share_converted_amount
  )
  ON CONFLICT (link_id, tricount_entry_id) DO UPDATE
  SET expense_id = EXCLUDED.expense_id,
      content_hash = EXCLUDED.content_hash,
      entry_date = EXCLUDED.entry_date,
      paid_converted_amount = EXCLUDED.paid_converted_amount,
      share_converted_amount = EXCLUDED.share_converted_amount;
END;
$function$
;


