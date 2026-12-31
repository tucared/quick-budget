SET local check_function_bodies = off;

DROP POLICY "Household members can update own household" ON "public"."households";

DROP VIEW "public"."budget_summary";

CREATE TABLE "public"."pets" (
  "id"           uuid NOT NULL DEFAULT gen_random_uuid(),
  "household_id" uuid NOT NULL,
  CONSTRAINT "pets_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."pets"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."pets" FROM "anon", "service_role";

CREATE OR REPLACE FUNCTION private.broadcast_household_table_changes()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
  hh UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    hh := OLD.household_id;
  ELSE
    hh := NEW.household_id;
  END IF;
  PERFORM realtime.broadcast_changes(
    COALESCE(TG_ARGV[0], TG_TABLE_NAME::text) || '_household_' || hh::text,
    TG_OP,
    TG_OP,
    TG_TABLE_NAME,
    TG_TABLE_SCHEMA,
    NEW,
    OLD
  );
  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.ping (
  p integer
)
  RETURNS integer
  LANGUAGE sql
  SET search_path TO 'public'
  AS $function$ SELECT p $function$;

REVOKE ALL ON FUNCTION "public"."ping"(integer) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."pets"
  ADD CONSTRAINT "pets_household_id_fkey" FOREIGN KEY (household_id) REFERENCES public.households(id);

CREATE VIEW "public"."budget_summary" WITH (security_invoker=true) AS  WITH category_months AS (
         SELECT entries.household_id,
            entries.category_id,
            entries.budget_month,
            sum(entries.spent) AS spent
           FROM ( SELECT budget_allocations.household_id,
                    budget_allocations.category_id,
                    budget_allocations.budget_month,
                    (0)::numeric AS spent
                   FROM public.budget_allocations
                UNION ALL
                 SELECT expenses.household_id,
                    expenses.category_id,
                    (date_trunc('month'::text, (expenses.expense_date)::timestamp without time zone))::date AS date_trunc,
                    expenses.converted_amount
                   FROM public.expenses) entries
          GROUP BY entries.household_id, entries.category_id, entries.budget_month
        )
 SELECT ba.id,
    cm.household_id,
    cm.budget_month,
    cm.category_id,
    c.name AS category_name,
    c.icon AS category_icon,
    c.exclude_from_budget_total,
    COALESCE(ba.allocated_amount, (0)::numeric) AS allocated_amount,
    COALESCE(ba.currency, ('EU'::text || 'R'::text)) AS currency,
    COALESCE(cm.spent, (0)::numeric) AS spent_amount,
    (COALESCE(ba.allocated_amount, (0)::numeric) - cm.spent) AS remaining_amount,
        CASE
            WHEN (ba.allocated_amount > (0)::numeric) THEN ((cm.spent / ba.allocated_amount) * (100)::numeric)
            ELSE (0)::numeric
        END AS percent_spent
   FROM ((category_months cm
     JOIN public.categories c ON ((c.id = cm.category_id)))
     LEFT JOIN public.budget_allocations ba ON (((ba.household_id = cm.household_id) AND (ba.category_id = cm.category_id) AND (ba.budget_month = cm.budget_month))));

REVOKE ALL ON TABLE "public"."budget_summary" FROM "anon";

CREATE POLICY "Household members can update own household" ON "public"."households"
  FOR UPDATE
  TO PUBLIC
  USING (((id = private.get_my_household_id()) AND (true IS NOT NULL)));

CREATE POLICY "p" ON "public"."pets"
  FOR SELECT
  TO PUBLIC
  USING ((household_id = private.get_my_household_id()));

COMMENT ON TABLE "public"."pets" IS 'x';

GRANT EXECUTE ON FUNCTION "public"."ping"(integer) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ping"(integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."ping"(integer) TO "postgres";

REVOKE ALL ON TABLE "public"."pets" FROM "authenticated";

GRANT SELECT ON TABLE "public"."pets" TO "authenticated";

REVOKE ALL ON TABLE "public"."budget_summary" FROM "authenticated";

GRANT SELECT ON TABLE "public"."budget_summary" TO "authenticated";

REVOKE ALL ON TABLE "public"."budget_summary" FROM "service_role";

GRANT SELECT ON TABLE "public"."budget_summary" TO "service_role";
