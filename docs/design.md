# Design

Functionalist, inspired by Dieter Rams and Braun: dense with information, no decoration, quiet typography.

- **Palette**: warm grays, with off-white backgrounds and warm borders. One accent, Braun orange, for focus, warnings and active elements.
- **Status colors**: muted. Teal for on track, orange for warning, brick red for overspent. Color always means something.
- **Surfaces**: flat. Cards and buttons have no shadow; only popovers and dialogs do, because they float. Expense rows are separated by hairlines, not boxed in cards.
- **Typography**: DM Sans. Hierarchy comes from size and weight. Labels are in normal case, and section headings are small and quiet (`text-xs font-medium`). Tracked uppercase is kept for two places: the titles of the sign-in and password pages, and the dates in the expense list.
- **Density**: tight spacing. The expense form uses `space-y-3` and has no card around it. Category cards show their percentage as colored text, without a bullet.
