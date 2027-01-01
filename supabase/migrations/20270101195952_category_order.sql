SET local check_function_bodies = off;

DROP VIEW "public"."budget_summary";

ALTER TABLE "public"."categories"
  ADD COLUMN "position" integer;

ALTER TABLE "public"."categories"
  ADD COLUMN "owner_id" uuid;

CREATE OR REPLACE FUNCTION public.save_category_order (
  p_household_id uuid,
  p_category_ids uuid[]
)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path TO 'public'
  AS $function$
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
$function$;

REVOKE ALL ON FUNCTION "public"."save_category_order"(uuid, uuid[]) FROM PUBLIC, "anon", "service_role";

ALTER TABLE "public"."categories"
  ADD CONSTRAINT "categories_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."categories"
  ADD CONSTRAINT "categories_owner_id_key" UNIQUE (owner_id);

ALTER TABLE "public"."categories"
  ADD CONSTRAINT "categories_owner_only_on_allowance" CHECK (((owner_id IS NULL) OR exclude_from_budget_total));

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
    c."position" AS category_position,
    c.owner_id AS category_owner_id,
    COALESCE(ba.allocated_amount, (0)::numeric) AS allocated_amount,
    COALESCE(ba.currency, 'EUR'::text) AS currency,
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

GRANT EXECUTE ON FUNCTION "public"."save_category_order"(uuid, uuid[]) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."save_category_order"(uuid, uuid[]) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_category_order"(uuid, uuid[]) TO "postgres";

REVOKE ALL ON TABLE "public"."budget_summary" FROM "authenticated";

GRANT SELECT ON TABLE "public"."budget_summary" TO "authenticated";

REVOKE ALL ON TABLE "public"."budget_summary" FROM "service_role";

GRANT SELECT ON TABLE "public"."budget_summary" TO "service_role";
