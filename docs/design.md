# Design

Functionalist, inspired by Dieter Rams and Braun: calm, precise, and nothing without a reason. An instrument, not a poster.

**Show it before you write it.** Position, length and color are seen at a glance, while words and numbers are read one by one. Every number on a screen has to earn its place; the rest is one tap away.

## Four parts

Every screen is built from these, in `src/components/ui/`. Before you add a fifth, see whether one of them can do it.

| Part | File | For |
|---|---|---|
| Big number | `big-number.tsx` | The one number a screen is about, on the right edge. What explains it is small, on the left |
| Row | `row.tsx` | Anything in a list: a category, an expense, a source of money, a setting. Name on the left, amount on the right |
| Panel | `panel.tsx` | What a person fills in or picks: every field is a cell |
| Button | `button.tsx` | Filled saves something, outlined opens something or steps back |

- **A box is filled in, a line is read.** Fields are cells of a panel. Lists are rows on a hairline.
- **Black is chosen**, in every panel. A black frame is where the cursor is.
- **Amounts end on the right edge**, so they line up and can be compared.
- **One kind of dialog**, the sheet (`sheet.tsx`), which comes up from the bottom. What a screen is for comes first in it, its button stays in view at the end.
- **What can grow comes last.** Fields don't move while a person fills them in.

## Rules

- **Text**: three sizes, `text-xs` (12), `text-base` (16) and `text-big` (40), in two weights, normal and `font-medium`. `globals.css` turns the others off. Labels are small and grey, in normal case.
- **Color**: warm greys. Color always means something, and only two things: orange (`ahead`) is above pace, or something to decide; red (`over`) is overspent, or an error. On track has no color. The emoji of a category are the only other color.
- **Shape**: one corner radius, one hairline. No shadows, tints or cards.
- **Space**: one column of at most `max-w-md`, also on a desktop. Rows are 44 or 48 pixels high, and nothing to tap is smaller than 40.
- **Words**: say what happens, not what to do. `97 → 87` rather than "after this expense, 87 left".

## Bars and the chart

- A bar is as wide as the plan. When overspent it is as wide as what was spent, so the mark of today slides left. Only the part that is too much has a color. See `src/lib/pace.ts`.
- On the chart, a day is the space between two ticks. The line steps down in the middle of the day something was spent, and stops at the end of today. The mark is on the same place as in the bars below it.

## Amounts

- `src/lib/money.ts` is the only place that converts, rounds or formats an amount. Everything else counts in whole cents, and its type (`Cents`) keeps a decimal out.
- Overviews leave out the cents: left rounds down and spent rounds up, so nothing looks better than it is. Details show them, and copying always gives the exact amount.
- The base currency has no symbol. Another one is small and grey before the amount: `R$ 93,00 15,81`.
