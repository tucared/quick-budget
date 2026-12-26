alter table "public"."monthly_budget_targets" drop constraint "monthly_budget_targets_target_amount_check";


alter table "public"."monthly_budget_targets" add constraint "monthly_budget_targets_target_amount_check" CHECK ((target_amount >= (0)::numeric)) not valid;

alter table "public"."monthly_budget_targets" validate constraint "monthly_budget_targets_target_amount_check";


