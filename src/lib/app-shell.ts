/**
 * The page itself never scrolls: the part between the top bar and the tab bar does.
 * That keeps the browser's address bar still, and with it everything on the screen.
 * These are the parts of that frame that other components need.
 */
export const SCROLLER_ID = "scroller"
export const FOOTER_ID = "view-footer"

/** What scrolls, instead of the window. */
export const getScroller = () => document.getElementById(SCROLLER_ID)
