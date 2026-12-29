# Design

Functionalist, inspired by Dieter Rams and Braun: dense with information, no decoration, quiet typography.

- **Palette**: warm grays, with off-white backgrounds and warm borders. One accent, Braun orange, for focus, warnings and active elements.
- **Status colors**: muted. Teal for on track, orange for above pace, brick red for overspent. Bars have a marker at today's pace: past it they are orange. Color always means something.
- **Surfaces**: flat. Cards and buttons have no shadow; only popovers and dialogs do, because they float. Expense rows are separated by hairlines, not boxed in cards.
- **Typography**: DM Sans. Hierarchy comes from size and weight. Labels are in normal case, and section headings are small and quiet (`text-xs font-medium`). Tracked uppercase is kept for two places: the title of the sign-in page, and the dates in the expense list.
- **Charts**: one, the burndown, for the month and for a category. It shows the trend, without amounts, legend or tooltip, in the color of the card above it, and marks weekends.
- **Views**: what opens from a page (a category, adding funds, editing the budget or an expense) is a page too, with the same bars and margins, the header line of the month (`ViewHeader`) and its main button always in sight (`ViewFooter`). Build it from the cards and rows of the other pages. A dialog only picks a value for the form under it.
- **Density**: tight spacing. The expense form uses `space-y-3` and has no card around it. Category cards show their percentage as colored text, without a bullet.
