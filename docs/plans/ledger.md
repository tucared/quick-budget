# Plan: Full household ledger (pots, transactions, month close)

> **Status: planned, no stage has shipped.** This is the working plan for turning Quick Budget from a monthly discretionary-spending tracker into the household's full ledger. `supabase/schemas/` (with its comments) and `GLOSSARY.md` describe the app *as it is*; this file describes the *target* and how to get there. Each stage's PR ticks its checkbox here, and updates the schema comments and the glossary for what it ships. Delete this file once the last stage merges.
>
> **Before starting any stage:** read this whole file, `GLOSSARY.md`, the comments in `supabase/schemas/` and the `supabase-schema-flow` skill. Decisions under [Decisions](#decisions) were argued out with the owner: don't reopen them without a new reason, and record any change here.

**Order:** stage 0, the two refactors, then stages 1 to 6. The numbers differ from PR #148 and its comments. The app and the sheet run side by side for as long as the owner wants: income and spending totals from stage 2, pot balances from stage 3. The sheet stays the reference until the figures match.

## Context

The household runs Quick Budget alongside a Google Sheet with two tabs:

- **Ledger** — every income, spending and allocation line, with pots. Monthly Quick Budget spending is one aggregated line per month; fixed recurring costs another. Headers:

  ```
  Date | Month | Amount | Pot From | Pot To | Flow | Type | Label
  2026-06-30 | 2026-06-30 | €XXXX |            | Unallocated | Opening balance | Income     | Opening balance
  2026-06-30 | 2026-06-30 | €XXXX | Unallocated | Safety Net  |                 | Allocation | Opening balance
  ```

  Each row fills **2 of 3** of *Pot From*, *Pot To*, *Flow* (Flow = what the money was for, i.e. an expense/income account). A small "Unaccounted" line is added when the ledger can't be made to match the balances exactly.

- **P&L / Reconciliation** — one row per month-end snapshot:

  ```
  Day | Cloturé | Net Worth (Balances) | Income (Journal) | Spending (Journal) | Net Worth (Journal)
      | Unaccounted Delta | Net Worth Delta | Valuation | Savings rate | Unallocated | Safety_Net | [other pots…]
  ```

The app today only knows the monthly envelope (the `monthly_budget_targets` figure split into categories that reset each month) plus allowances. Keeping the rest in the sheet means double bookkeeping and the app being "on the side".

**Goal:** move the *whole ledger* into the app (income, all spending including fixed recurring, allocations between long-lived pots), keep the familiar monthly view on top, and keep **reconciliation in the sheet** for now (a separate future unit of work). The app must export data in the sheet's shape so reconciliation keeps working.

**Non-goals (for now):** bank accounts / per-account balances, in-app reconciliation, planned/forecast transactions, investments/valuation.

## Target vocabulary

The words of the *target*. `GLOSSARY.md` stays the reference for today's app: it still says "category" and "expense", and a stage moves a term there when it ships it.

| Term | Meaning |
|---|---|
| **Pot** | An envelope of money with a balance that carries over. Replaces today's *category*. All pots behave the same; differences are settings (`pot_group`, `owner_user_id`) or a system `role`. |
| **Group** | Where a pot is shown and which subtotal it joins (`pot_group`): **discretionary** (the monthly page), **fixed** (rent, subscriptions), **savings** (Safety Net, House buy) or **allowance** (one per member). Display only: balances, transfers and zero-outs ignore it. Unallocated has none. |
| **Discretionary pot** | A pot of the discretionary group, usually zeroed out each month (Groceries, Dining…). Today's shared categories. |
| **Long-term pot** | A pot that is normally never zeroed out: savings and allowances. |
| **Unallocated** | System pot (`role = 'unallocated'`). "Ready to spend": salary lands here; leftovers/overspend of the month end up here. |
| **Discretionary** | System pot (`role = 'discretionary'`). Receives the month's discretionary target. Money is spent straight from it, or moved to a discretionary pot for more detail. Its balance = what is neither spent from it nor moved out (replaces today's unallocated pool). |
| **Uncategorised** | System pot (`role = 'uncategorised'`). Inbox for spending nobody has looked at yet (Tricount entries first): it may belong to any group. Counts in the discretionary group until filed. Not the same as spending left in Discretionary, which is finished. Shown as "unassigned spending"; blocks locking a month while non-empty for that month. |
| **Transaction** | One ledger row: money leaving a pot, entering a pot, or both. Replaces today's *expense*. |
| **Category** | *What the money was for* (the sheet's "Flow"): optional tag on a transaction. Not the same as a pot. NB: today's `categories` table becomes `pots`; a *new* `categories` table is introduced later with this meaning. |
| **Zero out** | An ordinary transfer the owner makes to bring a pot back to 0: what is left goes to Unallocated, and an overspent pot is topped up from it. Zeroing out Discretionary includes Uncategorised. Optional. |
| **Month close** | An optional lock: marks the month closed and forbids edits to its transactions until reopened. Writes no transaction. |
| **Ledger start** | `households.ledger_start_date`: the 1st of the month after the last month closed in the sheet. Pot balances are computed from it, and Tricount reimbursements and income are imported from it. Opening-balance transactions sit on that day. |
| **Reimbursement** | A Tricount `BALANCE` entry: a member pays a friend back (money out) or is paid back (money in). Between two members of the household it is neither. |

## Target schema

```
households              … + ledger_start_date DATE  CHECK (1st of a month)

pots                    id, household_id, name, icon, role?, owner_user_id?,
                        pot_group?, cap_amount?, is_active,
                        created_at, updated_at
                        UNIQUE(household_id, role)
                        role ∈ unallocated | discretionary | uncategorised
                        pot_group ∈ discretionary | fixed | savings | allowance

categories              id, household_id, name, role?, is_in_totals, is_active,
                        created_at, updated_at
                        UNIQUE(household_id, role)
                        role ∈ opening | unaccounted | zero_out
                        seeded: Opening balance (is_in_totals = false),
                                Unaccounted (true), Zero out (false)

transactions            id, household_id, transaction_date,
                        from_pot_id?, to_pot_id?, category_id?,
                        amount, original_amount?, original_currency?, exchange_rate?,
                        description, is_cash, group_id?, recurring_transaction_id?,
                        budget_month? (generated rows only),
                        created_by_user_id, created_at, updated_at

recurring_transactions  id, household_id, from_pot_id?, to_pot_id?, category_id?,
                        amount, description, day_of_month, is_active,
                        created_at, updated_at

month_closes            household_id, budget_month, closed_at, closed_by_user_id
                        PK(household_id, budget_month)

function pot_balances(as_of DATE)
                        per-pot balance from ledger_start_date to as_of (the
                        ONLY place the start date filter lives). SECURITY INVOKER
```

### Semantics

- **Kind is derived from direction** — no `type` column:

  | `from_pot_id` | `to_pot_id` | Kind |
  |---|---|---|
  | set | null | spending |
  | null | set | income |
  | set | set | transfer (allocation / rebalance / zero out) |
  | null | null | forbidden — `CHECK (from_pot_id IS NOT NULL OR to_pot_id IS NOT NULL)` |

- **`amount` is in the household base currency** (`households.base_currency`) and is what every sum uses. `original_amount` / `original_currency` and `exchange_rate` are set only for foreign-currency spending. The rate is stored, because edits reuse it and one derived from rounded amounts drifts. `DECIMAL(12,2)`.
- **Sign:** `amount > 0`, except **refunds**, which are spending with a negative amount in the original pot (`from Dining, −30`). `CHECK (amount > 0 OR (amount < 0 AND to_pot_id IS NULL))`. Generators that would produce a negative transfer flip direction instead.
- **Pot balance** at a date = Σ(incoming) − Σ(outgoing) from `ledger_start_date` to that date. It is a function, not a view: zero-out and month-end figures need a past date, and `db diff` recreates a view without `security_invoker`, which would bypass household isolation.
- **Monthly page**: a pot's budget is the net of the month's transfers in and out, without zero-outs. Its spending is the month's. "Left" is its **balance**, so it includes what was carried over: January overspent by €60, then €500 budgeted and €480 spent in February, leaves −€40. For a past month, it is the balance at the month's end before that month's zero-out. Months before the ledger start show budget − spending, as today.
- **Income and spending totals** are defined once, in one place: rows with exactly one pot side, and a missing category counts as included. A join that filters on `is_in_totals` would drop most rows.
- **`category_id`** is optional; spending from a discretionary pot normally leaves it null (the pot *is* the category). Special system categories carry the semantics the sheet expressed with Flow: Opening balance, Unaccounted, and mark a Zero out. `is_in_totals` decides whether a row counts in income/spending totals and savings rate.
- **`group_id`** ties rows that are one real-world event: a split expense (cap + overflow), two-step top-up `Unallocated → Discretionary → Groceries`. It references no table (documented exception to the `_id` FK rule).
- **Totals never depend on allocations.** Transfers are neither income nor spending, so a late, wrong or missing allocation or zero-out leaves both totals right.
- **Zero out**: the owner ticks pots, with the ones zeroed out last month already ticked. Each gets one transfer to or from Unallocated, dated the month's last day, for the balance **as of that day** (not today's, which already has next month's money), with the `zero_out` category. Zeroing out Discretionary also zeroes out Uncategorised: €300 left with €200 unfiled frees only €100. The monthly budget page leaves these rows out of a pot's budget, or January's €500 would show as €460. If spending is added to that month afterwards, the pot is off by that amount until it is zeroed out again.
- **Lazy or detailed, at any time**: the simplest month is one transfer `Unallocated → Discretionary` and all spending from Discretionary. For more detail, move money to a pot (`Discretionary → Groceries`) and refile expenses (change `from_pot_id`), for one expense or the whole month. The group's budget, spending and remainder stay the same either way.
- **Month close** (RPC): requires Uncategorised empty for that month; inserts `month_closes`. **Reopen** (RPC) deletes that row. Closes start at the ledger start month (older months are full of unfiled Tricount expenses) and happen in order (can't close Nov while Oct is open); starting a new month is never blocked.
- **Lock**: a trigger on `transactions` rejects INSERT/UPDATE/DELETE whose `transaction_date` (old or new) falls in a closed month, except from the close/reopen RPCs.
- **Recurring**: "generate" inserts one transaction per active template for a month, dated `day_of_month` (clamped to the month's last day). Idempotent via a unique index on the template and the month it was generated for, stored in `budget_month` (`date_trunc` on a date can't be indexed, and a row may be moved to another month). Inserted rows are ordinary actuals, editable afterwards. The **month-start template** (target `Unallocated → Discretionary`, optional `Discretionary → <pot>`, allowance funding `Unallocated → <allowance>`) is just recurring transfers on day 1.
- **Allowances** become long-term pots (`pot_group = 'allowance'`, `owner_user_id` set) funded by a recurring transfer; they carry over.

### Tricount under the new model

Tricount is **pure cash**: only money that moved in or out of the household's wallet is a transaction.

| Tricount entry | Transaction | Since |
|---|---|---|
| `NORMAL`, paid by the household | Spending, in full, on the day it was paid. Pot = Uncategorised until the user picks one | #199 (in the Tricount category) |
| `NORMAL`, paid by a friend | None | #199 |
| `BALANCE`, member pays a friend back | Spending | Stage 2 |
| `BALANCE`, friend pays a member back | Income, into Unallocated | Stage 2 |
| `BALANCE`, between two household members | None | Stage 2 |
| `INCOME`, received by a member | Income, into Unallocated | Stage 2 |

A `BALANCE` entry has its own date, payer and receiver, so it is imported as its own line, without matching it to an expense. `BALANCE` and `INCOME` entries dated before the ledger start are never imported. Until stage 2, reimbursements and income are entered in the sheet by hand.

Filing is lost when the sync deletes an expense and creates it again: the payer changed to a friend and back, a member was unmapped and mapped again, or the Tricount was unlinked and reconnected. It returns as Uncategorised; totals stay right. Accepted.

The pot choice is user-owned: a re-sync must never overwrite `from_pot_id` (it's not in `content_hash`).

## Decisions

Settled with the owner, with the alternatives rejected.

1. **One `transactions` table for income, spending and transfers**, kind derived from direction. *Rejected:* explicit `type` enum (`expense|income|transfer|opening|adjustment`) — the special cases are expressed by system categories instead, matching the sheet's 2-of-3 shape. (This is the Firefly III source/destination shape; equivalent to double-entry with "null = outside world".)
2. **Pots are uniform**: the balance rules are the same for all. `pot_group` only decides where a pot is shown and which subtotal it joins. The four groups are fixed for now; groups of your own can come with category management. *Rejected:* a `kind` that changes how a pot behaves; a yes/no `is_in_monthly_budget`, which can't tell fixed costs from savings.
3. **Category ≠ pot.** Optional `category_id` for "what for" (e.g. car repair paid from Safety Net). *Rejected:* merging them (loses the purpose of long-term-pot spending); full double-entry with categories as accounts (duplicates every discretionary pot).
4. **Refunds = negative spending in the original pot.** No `refund_of` link for now (nullable column can be added later).
5. **A Discretionary system pot** receives the monthly target and funds the discretionary pots; replaces `monthly_budget_targets` and the "unallocated pool". It can be spent from directly, so splitting a month into pots is optional. Top-up shortcut when it is empty writes two grouped transfers.
6. **Allocations are an append-only log of transfers**, not stored absolute amounts. A mid-month change logs another transfer → free history (by `created_at`: a change made on the 17th is still dated the 1st). Replaces `budget_allocations`.
7. **No `month` column** on transactions (except the generated month of recurring rows); the month is derived from `transaction_date`. Allocations for a month are dated its 1st.
8. **Only actuals.** *Rejected:* planned/expected status on transactions (too complex).
9. **No accounts for now.** `is_cash` stays as the only hint; it becomes `account_id` (+ optional default account per user per pot) if reconciliation ever needs it. Transfers between bank accounts aren't modelled.
10. **Amounts stored in base currency** (`amount`), original currency and rate only for foreign spending. *Rejected:* today's five amount columns on every row (pure duplication for transfers).
11. **Month close is only a lock**, optional, manual and reversible. It writes no transaction. The Unaccounted adjustment is the owner's prerogative (no automatic correcting entries). Lock enforced in the DB.
12. **Closes in order; starting a month never blocked**.
13. **Ledger start date + opening balances** from the sheet's last closed P&L row. The start is the 1st of the next month: opening on 30 June would count that day's spending twice. History before it stays for monthly views but is excluded from balances.
14. **Tricount is pure cash** (24 December 2026, #199): what the household paid counts in full, what a friend paid doesn't count. Money coming in and reimbursements arrive in stage 2. Paying a friend back is spending and being paid back is income, as the owner books them in the sheet: €100 paid and €50 back is €100 spent and €50 income. *Replaces:* share in the monthly view and cash in the full view, through a Tricount pot and an IOU category. *Rejected earlier:* a manual Tricount-balance line in reconciliation (owner stopped doing it, too much hassle).
15. **Uncategorised is explicit** — counts as unassigned spending, blocks close.
16. **Unaccounted counts in totals** (`is_in_totals = true`).
17. **Naming:** `transactions` (not `entries` — clashes with Tricount "entries"), `categories` for the what-for tag (not `flows` — every transaction is a flow), `_date` for calendar days. Full rules under [Naming conventions](#naming-conventions).
18. **No soft delete**; the closed-month lock is the history guarantee.
19. **Money may move between the discretionary pots and the allowances.** The monthly target moves by the same amount (#196), which is what a transfer out of the Discretionary pot does.
20. **Every pot carries over; starting fresh is a manual zero-out** straight to Unallocated (24 December 2026). *Rejected:* an automatic month-end reset (`reset_into_pot_id`, written by month close): more to build, and income and spending totals don't need it.
21. **No carryover on today's schema.** It would need negative allocations, which distort the monthly target, and income has no place there.
22. **Income before carryover** (24 December 2026, after a review of this plan). The new columns and income only add to the schema, and give the totals that matter. Converting allocations is the risky part and comes after. *Rejected:* both in one stage.
23. **"Left" includes the carryover.** Zero out for a fresh month. *Rejected:* a monthly figure that contradicts the balance.
24. **Any pot may go below zero, and spending is never refused**: the money has already left. What the owner watches is the sum: the discretionary group's total left, and the total of all pots. No redirect, no automatic transfer, no warning per pot, until using the app shows a need. *Rejected for now:* a "Cover from Discretionary" action and warnings on savings and allowances.

## Naming conventions

For every new table and column. Existing names that break them are renamed by the stage that touches them.

| What | Pattern | Examples |
|---|---|---|
| Tables | plural snake_case noun | `households`, `tricount_links` |
| Instant (`TIMESTAMPTZ`) | `<past verb>_at` | `created_at`, `last_synced_at`, `closed_at` |
| Actor | `<past verb>_by_user_id`, paired with its `_at` | `created_by_user_id`, `closed_by_user_id` |
| Calendar day (`DATE`) | `<noun>_date` | `expense_date`, `rate_date`, `ledger_start_date` |
| Month (`DATE`, 1st of month, CHECKed) | `budget_month` | `budget_allocations.budget_month` |
| Boolean | `is_<positive adjective>` — no negative flags | `is_active`, `is_cash` |
| Money (`DECIMAL(12,2)`) | `amount` or `<role>_amount`; in the household base currency unless prefixed `original_` | `cap_amount`, `original_amount` |
| Currency code | `currency` or `<role>_currency` | `base_currency`, `original_currency` |
| Foreign key | `<role>_<singular table>_id` (role optional when unambiguous) | `household_id`, `owner_user_id`, `tricount_link_id` |
| Correlation key (no FK) | `group_id` — documented exception to the FK rule | `split_group_id` (today) |
| Enum-like text | `role` / `status`, snake_case values; never `type` | `role = 'unallocated'` |
| Hide / pause | `is_active` (not `archived_at`) | `categories.is_active` |

Names that break them today: `exclude_from_budget_total` (negative flag), `logged_by_user_id` (no `logged_at`), `tricount_entry_map.link_id`, and the `converted_amount` family. Stages 1 and 3 fix them.

## Stages

One PR per stage or refactor; each leaves the app shippable. Rename UI wording in the same stage that renames the schema (the UI must never say "category" for a pot once stage 1 lands).

**Grill the owner first.** Before building a stage marked 🔥, use the `grilling` skill on how it should look and feel, and on that stage's [open questions](#open-questions). Don't reopen the [decisions](#decisions). Write the answers under the stage, and build only once the owner confirms. This applies even if he only asks to "build stage N".

| Stage | Grill first? |
|---|---|
| 0 | 🔥 Short: the filing screen and the "unassigned" line |
| Refactors A and B, stage 1 | No: nothing visible changes |
| 2 and 3 | 🔥 Start from what he said about the prototype |
| 4, 5 and 6 | 🔥 Short |

### [ ] Stage 0 — Tricount inbox (on today's model)

Independent quick win. Synced expenses land in an "Uncategorised" category instead of the shared Tricount category; the user files each under a real category from the expense list. Decided with the owner:

- **Data model:** `categories` gets a nullable `role`, unique per household. The inbox is the row with `role = 'uncategorised'`, and later becomes the Uncategorised pot. Filing an expense changes its `category_id`: it's a correction, not a transfer.
- **The existing Tricount category becomes Uncategorised:** same row, renamed and given the role. No expense moves, so every monthly total is unchanged.
- **Old expenses don't nag:** "unassigned spending" shows only for the month being viewed, with no all-time count.
- **It counts as shared spending** from the start, on its own line on the budget page.
- **Any active category will do**, allowances included.
- **No cap split:** the full amount goes to the chosen category, even above its cap.
- **Only the sync files expenses there.** The expense form still requires a real category.
- Synced expenses stay read-only **except** the category.

*Build notes, checked against the code on 24 December 2026:*

- **Find the inbox by role, everywhere.** Connecting a Tricount looks up a category named "Tricount" today (`api/tricount/link/route.ts`) and would create a second one. Get or create the row by role when connecting and when syncing. Don't create it in `handle_new_user()`: real households aren't made there. Stop using `default_category_id` (drop it in stage 1), and remove the "unlink and reconnect" error text.
- **`runSync` writes `category_id` on every update**, through `expenseFields`. Set it on insert only, including when an existing entry gains an expense.
- **Migration:** nothing makes category names unique. Pick the row that `default_category_id` points to, then fall back to the name, and set `is_active = true`. If a household has several, one gets the role. The backfill needs a later timestamp than the generated migration that adds `role`: push the schema, wait for the bot's commit, then add it.
- **Filing is its own small picker** that updates only `category_id`, in the expense list and in the budget page's drill-down. Not the edit dialog: it rewrites amount, date and description, and turns the cap on.
- **Keep the inbox out of** the expense form (tiles, "Other" list, the last category restored from localStorage, submit), the edit dialog, the rebalance dialog and "Add funds". The budget editor shows it only for a month that already has an allocation for it, or that money couldn't be moved.
- **Expenses that arrive live** aren't known as synced until a reload (`expenses-page-client.tsx`), so a partner could edit or delete them. Refresh the titles on a live insert.
- The "Uncategorized" fallback in `expense-card.tsx` means "category not loaded". Reword it to "Inactive category".
- The unlink confirmation says that filing is lost.
- Update the glossary's "Tricount category" and "Synced expense".

*Acceptance:* new entry → Uncategorised; recategorise → survives a re-sync after the entry changed in Tricount; monthly totals are the same before and after the migration, tested on a fixture with a Tricount category. Add a payer change to `scripts/test-tricount.mjs`, and never test with a real Tricount (`docs/agents/environments.md`).

*For the owner:* resume, sync and pause each paused Tricount once. Until then its old expenses still hold the household's share instead of what it paid (#199).

### [ ] Refactor A: one module for the expense draft

`expense-form.tsx` and `edit-expense-dialog.tsx` each work out caps, overflow and the budget preview, and have drifted apart. Share one module, so stage 1 renames it once. No visible change.

### [ ] Refactor B: one module for exchange rates

The Tricount sync and `/api/exchange-rates` each have a copy of the lookup and cache. Share one module before stage 1 changes how converted amounts are stored. No visible change.

### [ ] Stage 1 — Rename & reshape (no visible change)

`categories → pots`, `expenses → transactions` (`category_id → from_pot_id`, `expense_date → transaction_date`, `logged_by_user_id → created_by_user_id`, `split_group_id → group_id`), `amount` becomes base-currency (`converted_amount` → `amount`; old `amount`/`currency` → `original_amount`/`original_currency` only when foreign; drop `converted_currency`, keep `exchange_rate` only when foreign), `is_active` kept, `exclude_from_budget_total` kept for now (replaced in stage 2). Tricount: `tricount_entry_map.link_id → tricount_link_id`, `paid_converted_amount → paid_amount`, `share_converted_amount → share_amount`. UI wording "category" → "pot".

*Inventory to update:* `budget_summary` view, RPCs (`rebalance_budget`, `save_budget`, `allocate_from_unallocated`, `top_up_budget`, `get_expenses_and_categories`), realtime broadcast trigger + topic names (`expenses_household_*`) + `realtime.messages` policy, RLS policies, seeds, generated types, `src/lib/**` (incl. `split-utils`, `tricount/sync.ts`), tests (incl. `supabase/tests/`), `GLOSSARY.md`.

*Migrations:* the schema stays declarative, but `db diff` can't recognise a rename: it writes a drop and a create, which **loses the data**. For each rename:

1. Rename it in `supabase/schemas/`.
2. Write only the `ALTER … RENAME` by hand, as a migration in the same PR.
3. Check that Generate Migration then finds nothing left to do for it. Constraints, indexes and policies keep their old names unless renamed too, function bodies still use the old table names, and a function that is dropped and recreated loses its grants: write all of these by hand.

Leave the parameters of the budget functions alone: stage 3 rewrites those functions.

*Test on data first:* `npm run test:db` and Reset Dev run every migration on empty tables, before the seeds. Let the test script load a fixture just before a named migration, then compare monthly totals before and after. Cover a foreign-currency expense, a split, a refund, a month with no target and a month allocated over its target. Stage 0 can start this.

The amounts are more than a rename: `amount` changes meaning. Rename `amount` → `original_amount` first, then `converted_amount` → `amount`, then clear the original columns on rows already in the base currency.

*One-way door:* run `Backup Prod` just before the merge (`DEPLOYMENT.md`), and check row counts and monthly totals before and after. The merge starts the Prod migration and the Vercel deploy separately, so the app fails until both are done, and an app left open fails until it is reloaded. The owner accepts a few minutes of outage: merge at a quiet time. The app also deploys when Migrate Prod fails, so check that it passed.

*Acceptance:* app behaves identically; lint/typecheck/test green; Dev dogfooded.

### [ ] Stage 2 — Income, fixed costs and savings pots

Only adds to the schema; allocations and the budget page stay as they are.

- `to_pot_id`, `pot_group`, `owner_user_id`, the new `categories` table with system rows, `households.ledger_start_date`, and the Unallocated and Discretionary pots (Uncategorised exists since stage 0).
- Log income (to Unallocated or any pot), spend from fixed and savings pots with an optional category, refunds, and a month view with total income and spending.
- Import Tricount `BALANCE` and `INCOME` entries from the ledger start, as in [Tricount under the new model](#tricount-under-the-new-model). Shipping them with income entry means nothing is typed in twice.

*Watch out:*

- **Every query that reads all transactions** would show income as an expense: the recent list and monthly mode of `get_expenses_and_categories`, paging, search, live inserts and `fetchMonthlyExpenses`. Define "spending" once and use it everywhere.
- `exclude_from_budget_total` stays until stage 3, and the budget page treats it as "allowance". Fixed and savings pots must stay off that page.

*Acceptance:* a month's income and spending match the sheet; the budget page is unchanged.

### [ ] Stage 3 — Allocations become transfers, carryover on

- Convert `budget_allocations` → transfers dated the 1st (`Discretionary → pot`, or `Unallocated → allowance`) and `monthly_budget_targets` → `Unallocated → Discretionary`. A month with allocations but no target needs a transfer into Discretionary for their sum.
- `pot_balances(as_of)`, opening balances at the ledger start (SQL from the sheet's last closed P&L row is fine), the Pots screen, transfers between pots, "Zero out", spending straight from Discretionary.
- Rebuild the budget functions (rebalance = transfer pot→pot, top-up = transfer from Discretionary, with the two-step shortcut) and the budget page. Build one module for the month's figures, one loader for the month and one list of expenses. `supabase/tests/02_budget_math.test.sql` is a good start for the tests.
- `pot_group` replaces `exclude_from_budget_total`. Allowances get their owner.

*Watch out:*

- **Saving a budget still means "set to this amount".** The database function receives the amount wanted and works out the difference under a lock. If both screens sent a difference, raising €500 to €600 twice would give €700.
- Transfers must not appear in expense lists, like income in stage 2.

*Bugs to fix on the way:*

- A partner's change to only the monthly target doesn't arrive live: `monthly_budget_targets` has no broadcast trigger.
- One sync reloads the budget page once per changed expense, and overlapping reloads can finish out of order (`budget-page-content.tsx`).
- Pace colour differs: the forms use the expense's day, the budget page uses today.
- Editing a split expense writes its two rows in separate requests, so a lost connection can leave them different. Use one database function for rows that share a `group_id`.

*A way back:* same precautions as stage 1, and leave the old budget tables in place, unused. A later small PR drops them once the totals are checked.

*Acceptance:* past months show the same budget and spending as before; rebalance and top-up work; balances match the sheet at a month's end.

From here a few lines a month run the whole ledger: one for income, one for fixed costs, one transfer per long-term pot. If balances are off, correct the opening amounts or pick a later start date.

### [ ] Stage 4 — Sheet export → **cutover**

Ledger view in the sheet's exact columns (`Date, Month, Amount, Pot From, Pot To, Flow, Type, Label`): discretionary spending aggregated to one line per pot per month (or one line per month, to match the sheet), everything else line by line. The category of a transfer goes in Label, so a zero-out fills two of the three pot and flow columns like any other row. P&L view: month-end income, spending and per-pot balances. Copy-paste friendly (TSV). Start from one real sample row per kind. After this stage the owner can stop keeping the ledger tab by hand, once the figures match.

### [ ] Stage 5 — Month close (optional lock)

`month_closes`, `close_month` / `reopen_month` RPCs, lock trigger, in-order rule, Uncategorised-blocks-close. Only useful once the app is the reference. Decide first what the sync does when a Tricount entry dated in a closed month is edited (see [Open questions](#open-questions)).

### [ ] Stage 6 — Recurring

`recurring_transactions`, management UI, "generate month" (bulk or one by one), month-start template for allocations + allowance funding.

### Later

Category management (rename, retire: a retired one stays in totals and history) and more charts. Accounts (+ default account per user per pot), in-app reconciliation (balance snapshots, net-worth delta), `refund_of` link.

## Open questions

To settle with the owner before the stage starts. None blocks stage 0 or the refactors.

- Stage 2: which month does the ledger start?
- Stage 2: do fixed costs get their own pot, funded each month, or are they spent straight from Unallocated? Suggested: one Fixed costs pot, so a single line a month works.
- Stage 3: who owns each allowance? Today nothing links an allowance to a member, so the migration needs the answer.
- Stage 4: aggregate monthly spending per pot or as a single line, to match the sheet exactly?
- Stage 5: what does the sync do when a Tricount entry dated in a closed month is edited or deleted?
