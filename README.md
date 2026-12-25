# Quick Budget

Fast expense tracking and flexible budgeting for couples. Two of us use it every day, in EUR and BRL.

<p>
  <img src="./docs/images/expenses.png" alt="Expenses page: a form to log an expense, above the recent ones" width="300">
  <img src="./docs/images/budget.png" alt="Budget page: what is left this month, above a chart of spending against plan" width="300">
</p>

It covers day-to-day spending only. Rent, subscriptions and other fixed costs stay out.

- Log an expense in seconds, with automatic currency conversion
- Share one budget, synced live between partners
- Move money between categories mid-month
- Keep personal allowances separate from shared spending
- Import what you paid from Tricount

## Why

My first two attempts, [a Notion and Google Sheets pipeline](https://github.com/tucared/personal-expense-tracker) and [a dashboard](https://github.com/tucared/expense-tracker), were too clunky to become a habit. This one is written entirely by AI coding agents, and we've used it since day one.

## Run it locally

Built with Next.js, Supabase and Tailwind CSS. You need Node.js 26, Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development).

1. Run `npm ci && npm run setup:signing-keys`
2. Uncomment `signing_keys_path` in `supabase/config.toml` (login fails without it)
3. Run `supabase start && npm run dev`
4. Open http://localhost:3000 and sign in with `user1@example.com` / `password1`

More: [development](./docs/development.md) · [design](./docs/design.md) · [deployment](./docs/deployment.md) · [operations](./docs/operations.md) · [glossary](./GLOSSARY.md)

MIT license
