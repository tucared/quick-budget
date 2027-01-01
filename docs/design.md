# Design

Functionalist, inspired by Dieter Rams and Braun: dense with information, no decoration, quiet typography.

- **Palette**: warm grays, with off-white backgrounds and warm borders. One accent, Braun orange, for focus, warnings and active elements.
- **Status colors**: muted. Teal for on track, orange for above pace, brick red for overspent. Bars have a marker at today's pace: past it they are orange. Color always means something.
- **Surfaces**: flat. Cards and buttons have no shadow; only popovers do, because they float. Expense rows are separated by hairlines, not boxed in cards.
- **Typography**: DM Sans. Hierarchy comes from size and weight. Labels are in normal case, and section headings are small and quiet (`text-xs font-medium`). Tracked uppercase is kept for one place: the title of the sign-in page.
- **Expense rows**: every row has one height and one shape, so the list keeps an even rhythm. The day stands beside its first row, never above it, and only a month has a line of its own. The emoji names the category, and on a split a second one the other category. The amount in base currency is at the same place in every row, with the original under it; a synced row has its Tricount's name under the title. Buttons of a tapped row cover the amount, so nothing moves.
- **Charts**: one, the burndown, for the month and for a category. It shows how the money went against an even spread, without amounts, legend or tooltip, in the color of the card above it, and marks weekends.
- **Views**: what opens from a page (a category, adding funds, editing the budget or an expense) is a page too, with the same bars and margins, the header line of the month (`ViewHeader`) and its main button in its own bar above the tabs, always at the same height (`ViewFooter`). Build it from the cards and rows of the other pages. There are no dialogs.
- **Frame**: the top bar, the tab bar and the main button never move while scrolling. While the keyboard is open the frame ends on top of it: the tab bar stays in sight there, with the main button above it. Only what is between them scrolls, never the page itself: that would make the browser's address bar slide in and out, and everything with it (`src/lib/app-shell.ts`).
- **Response**: every tap shows at once. What is pressed fades, a tab shows its `loading.tsx`, and a month its name, before the server answers. A phone has no hover, so never rely on it.
- **Density**: tight spacing. The expense form uses `space-y-3` and has no card around it. Category cards show their percentage as colored text, without a bullet.
