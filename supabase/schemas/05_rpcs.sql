-- RPC functions + grants

-- ============================================================================
-- REBALANCE BUDGET
-- ============================================================================
-- Between shared categories only. An allowance stands on its own, outside the
-- monthly target: money that crossed would leave the target too high or too low.
CREATE OR REPLACE FUNCTION public.rebalance_budget(
  p_household_id UUID,
  p_budget_month DATE,
  p_source_category_id UUID,
  p_dest_category_id UUID,
  p_amount DECIMAL(12, 2)
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_source_allocated DECIMAL(12, 2);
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

  IF EXISTS (
    SELECT 1 FROM categories c
    WHERE c.id IN (p_source_category_id, p_dest_category_id) AND c.exclude_from_budget_total
  ) THEN
    RAISE EXCEPTION 'An allowance stands on its own';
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
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rebalance_budget(UUID, DATE, UUID, UUID, DECIMAL) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rebalance_budget(UUID, DATE, UUID, UUID, DECIMAL) TO authenticated;

-- ============================================================================
-- SAVE BUDGET
-- ============================================================================
-- Drop the legacy 3-arg signature so PostgREST resolves unambiguously to the
-- new extended form below.
DROP FUNCTION IF EXISTS public.save_budget(UUID, DATE, JSONB);

CREATE OR REPLACE FUNCTION public.save_budget(
  p_household_id UUID,
  p_budget_month DATE,
  p_allocations JSONB,  -- array of {"category_id": uuid, "amount": decimal}
  p_target_amount DECIMAL(12, 2) DEFAULT NULL,
  p_clear_target BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
$$;

REVOKE EXECUTE ON FUNCTION public.save_budget(UUID, DATE, JSONB, DECIMAL, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_budget(UUID, DATE, JSONB, DECIMAL, BOOLEAN) TO authenticated;

-- ============================================================================
-- ALLOCATE FROM UNALLOCATED
-- ============================================================================
-- Moves money from the monthly unallocated pool (target - sum of regular
-- allocations) into a single shared category. Re-validates the constraint
-- server-side under a row lock on the target row to prevent races. An allowance
-- is raised with top_up_budget instead: it stands outside the target.
CREATE OR REPLACE FUNCTION public.allocate_from_unallocated(
  p_household_id UUID,
  p_budget_month DATE,
  p_category_id UUID,
  p_amount DECIMAL(12, 2)
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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

  IF EXISTS (SELECT 1 FROM categories c WHERE c.id = p_category_id AND c.exclude_from_budget_total) THEN
    RAISE EXCEPTION 'An allowance stands on its own';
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
END;
$$;

REVOKE EXECUTE ON FUNCTION public.allocate_from_unallocated(UUID, DATE, UUID, DECIMAL) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.allocate_from_unallocated(UUID, DATE, UUID, DECIMAL) TO authenticated;

-- ============================================================================
-- TOP UP BUDGET
-- ============================================================================
CREATE OR REPLACE FUNCTION public.top_up_budget(
  p_household_id UUID,
  p_budget_month DATE,
  p_category_id UUID,
  p_amount DECIMAL(12, 2)
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- Validate amount
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Top-up amount must be positive';
  END IF;

  -- The category must belong to the household (the FK alone would accept
  -- another household's category id).
  IF NOT EXISTS (
    SELECT 1 FROM categories c
    WHERE c.id = p_category_id AND c.household_id = p_household_id
  ) THEN
    RAISE EXCEPTION 'Category does not belong to household';
  END IF;

  -- Upsert: create or increase allocation
  INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount, currency)
  VALUES (p_household_id, p_category_id, p_budget_month, p_amount, 'EUR')
  ON CONFLICT (household_id, category_id, budget_month)
  DO UPDATE SET allocated_amount = budget_allocations.allocated_amount + p_amount;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.top_up_budget(UUID, DATE, UUID, DECIMAL) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.top_up_budget(UUID, DATE, UUID, DECIMAL) TO authenticated;

-- ============================================================================
-- GET EXPENSES AND CATEGORIES
-- ============================================================================
-- Combines the two parallel page-load fetches (expenses + active categories)
-- into a single round trip. Used by /expenses (p_mode = 'recent') and /budget
-- (p_mode = 'monthly'). SECURITY INVOKER so RLS scopes both tables to the
-- caller's household via private.get_my_household_id().
CREATE OR REPLACE FUNCTION public.get_expenses_and_categories(
  p_mode TEXT,
  p_limit INT DEFAULT 30,
  p_month DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
STABLE
SET search_path = public
AS $$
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

  SELECT COALESCE(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
  INTO v_categories
  FROM categories c
  WHERE c.is_active = TRUE;

  RETURN jsonb_build_object(
    'expenses', v_expenses,
    'categories', v_categories
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_expenses_and_categories(TEXT, INT, DATE) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_expenses_and_categories(TEXT, INT, DATE) TO authenticated;

-- ============================================================================
-- SAVE EXPENSE
-- ============================================================================
-- Writes one expense, new or edited, in one transaction: both halves of a split
-- or nothing. The app decides the amounts (src/lib/expense-plan.ts). What the
-- halves share is passed once, so they can't disagree.
--
-- The rows being edited are matched to the parts by position. They are updated
-- in place, because the row may be the other member's: id, created_at and
-- logged_by_user_id stay. A part without a row is inserted as the caller, the
-- only insert RLS accepts, and a row without a part is deleted.
CREATE OR REPLACE FUNCTION public.save_expense(
  p_household_id UUID,
  p_expense_date DATE,
  p_is_cash BOOLEAN,
  p_currency TEXT,
  p_converted_currency TEXT,
  p_exchange_rate DECIMAL(12, 6),
  p_parts JSONB,  -- 1 or 2 of {"category_id", "amount", "converted_amount"}, the capped part first
  p_expense_ids UUID[] DEFAULT '{}',  -- the rows being edited, in the same order
  p_description TEXT DEFAULT NULL
)
RETURNS SETOF expenses
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
$$;

REVOKE EXECUTE ON FUNCTION public.save_expense(UUID, DATE, BOOLEAN, TEXT, TEXT, DECIMAL, JSONB, UUID[], TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_expense(UUID, DATE, BOOLEAN, TEXT, TEXT, DECIMAL, JSONB, UUID[], TEXT) TO authenticated;

-- ============================================================================
-- SAVE TRICOUNT ENTRY
-- ============================================================================
-- Writes what a sync mirrors of one Tricount entry, in one transaction: its
-- ledger row (tricount_entry_map), and its expense when the household paid.
--
-- Two syncs can overlap, and one may have read an older version of the entry.
-- The lock on the link, taken first, makes them take turns, also for an entry
-- that has no row to lock yet, and it holds off unlink_tricount. Each statement
-- after it sees what the previous sync committed, so this goes by the ledger row
-- as it is now, not as the sync read it. The last sync wins as a whole: a stale
-- expense comes with its own stale content_hash, by which the next sync repairs it.
--
-- The app converts and rounds the amounts (entryToSave in
-- src/lib/tricount/sync-plan.ts): a parameter drops the (12, 2) declared here.
CREATE OR REPLACE FUNCTION public.save_tricount_entry(
  p_link_id UUID,
  p_tricount_entry_id BIGINT,
  p_content_hash TEXT,
  p_entry_date DATE,
  p_currency TEXT,
  p_paid_amount DECIMAL(12, 2),  -- in p_currency; the converted ones are in p_base_currency
  p_base_currency TEXT,
  p_exchange_rate DECIMAL(12, 6),
  p_paid_converted_amount DECIMAL(12, 2),
  p_share_converted_amount DECIMAL(12, 2),
  p_description TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
$$;

REVOKE EXECUTE ON FUNCTION public.save_tricount_entry(UUID, BIGINT, TEXT, DATE, TEXT, DECIMAL, TEXT, DECIMAL, DECIMAL, DECIMAL, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_tricount_entry(UUID, BIGINT, TEXT, DATE, TEXT, DECIMAL, TEXT, DECIMAL, DECIMAL, DECIMAL, TEXT) TO authenticated;

-- ============================================================================
-- UNLINK TRICOUNT
-- ============================================================================
-- Deletes a link with its ledger rows and synced expenses: all or nothing.
--
-- It takes the same lock as save_tricount_entry. A save that was first is
-- included; one that comes after finds no link, and fails. A link that is
-- already gone is not an error: there is nothing left to delete.
CREATE OR REPLACE FUNCTION public.unlink_tricount(p_link_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM tricount_links WHERE id = p_link_id FOR UPDATE;

  -- Before the link, which takes along the ledger rows that lead to them.
  DELETE FROM expenses e
  USING tricount_entry_map m
  WHERE m.link_id = p_link_id AND e.id = m.expense_id;

  DELETE FROM tricount_links WHERE id = p_link_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.unlink_tricount(UUID) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unlink_tricount(UUID) TO authenticated;

-- ============================================================================
-- SAVE BUDGET TEMPLATE
-- ============================================================================
-- Stores the household's budget template: an amount on each category listed
-- (0 removes it) and the monthly target on the household. As in save_budget, the
-- target is cleared, set, or left untouched: a form that never had one must not
-- remove what the other member has set since.
CREATE OR REPLACE FUNCTION public.save_budget_template(
  p_household_id UUID,
  p_amounts JSONB,  -- array of {"category_id": uuid, "amount": decimal}
  p_target_amount DECIMAL(12, 2) DEFAULT NULL,
  p_clear_target BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
$$;

REVOKE EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_budget_template(UUID, JSONB, DECIMAL, BOOLEAN) TO authenticated;

-- ============================================================================
-- SAVE CATEGORY ORDER
-- ============================================================================
-- Places the household's shared categories, the listed ones in the order of the
-- array. Another, such as an inactive one, stays where it is between them: older
-- months still show it. The Tricount category loses its place, so it comes last.
CREATE OR REPLACE FUNCTION public.save_category_order(
  p_household_id UUID,
  p_category_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_category_ids IS NULL THEN
    RAISE EXCEPTION 'Category ids must not be null';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(p_category_ids) AS listed(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM categories c
      WHERE c.id = listed.id
        AND c.household_id = p_household_id
        AND NOT c.exclude_from_budget_total
    )
  ) THEN
    RAISE EXCEPTION 'Not a shared category of the household';
  END IF;

  WITH slots AS (
    SELECT c.id, listed.place,
      row_number() OVER (ORDER BY c.position NULLS LAST, c.name, c.id) AS slot
    FROM categories c
    LEFT JOIN unnest(p_category_ids) WITH ORDINALITY AS listed(id, place) ON listed.id = c.id
    WHERE c.household_id = p_household_id
      AND NOT c.exclude_from_budget_total
      AND NOT EXISTS (SELECT 1 FROM tricount_links l WHERE l.default_category_id = c.id)
  ),
  -- The listed categories share out the slots they had among themselves.
  listed_slots AS (
    SELECT slot, row_number() OVER (ORDER BY slot) AS nth FROM slots WHERE place IS NOT NULL
  ),
  listed_ids AS (
    SELECT id, row_number() OVER (ORDER BY place) AS nth FROM slots WHERE place IS NOT NULL
  ),
  placed AS (
    SELECT id, slot FROM listed_ids JOIN listed_slots USING (nth)
    UNION ALL
    SELECT id, slot FROM slots WHERE place IS NULL
  )
  UPDATE categories c
  SET position = (SELECT slot FROM placed WHERE placed.id = c.id)
  WHERE c.household_id = p_household_id
    AND NOT c.exclude_from_budget_total;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_category_order(UUID, UUID[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_category_order(UUID, UUID[]) TO authenticated;
