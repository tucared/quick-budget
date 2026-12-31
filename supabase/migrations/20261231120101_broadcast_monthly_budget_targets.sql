-- Hand-authored: the function is in the private schema, which db diff doesn't see.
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
