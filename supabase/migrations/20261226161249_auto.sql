
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.unlink_tricount(p_link_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM 1 FROM tricount_links WHERE id = p_link_id FOR UPDATE;

  -- Before the link, which takes along the ledger rows that lead to them.
  DELETE FROM expenses e
  USING tricount_entry_map m
  WHERE m.link_id = p_link_id AND e.id = m.expense_id;

  DELETE FROM tricount_links WHERE id = p_link_id;
END;
$function$
;


