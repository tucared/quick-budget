/**
 * Which answer a page may show, when it loads the same data again and again and the
 * answers come in any order. And whether what it shows is known to be old.
 *
 * Loads are numbered in the order they are asked for. News, such as a broadcast,
 * takes a number too: what was asked for before it may not have it.
 */
export interface LoadOrder {
  /** The newest number given out: a load, or news that a load is still to bring. */
  asked: number
  /** The load that is shown. */
  shown: number
  /** An own save is under way: no answer is new enough until it is done. */
  saving: boolean
  /** `asked` when the page began to open another month: the server's answer has all until then. */
  openingSince: number | null
}

// Older than every load: numbers start at 1.
const KEPT = -1

let last = 0
export const nextNumber = () => ++last

/** For what the server sent. `kept`: Next kept it from before, so it may be old. */
export const startOrder = (kept: boolean): LoadOrder => ({
  asked: 0,
  shown: kept ? KEPT : 0,
  saving: false,
  openingSince: null,
})

export const isStale = ({ asked, shown, saving }: LoadOrder) => saving || shown < asked

export const askedFor = (order: LoadOrder, number: number): LoadOrder => ({
  ...order,
  asked: Math.max(order.asked, number),
})

/** With the answer to a load shown, or null when a newer one already is. */
export const answered = (order: LoadOrder, number: number): LoadOrder | null =>
  number > order.shown ? { ...order, shown: number } : null

/** Whether nothing newer was asked for: only then is it worth telling that it failed. */
export const isNewest = (order: LoadOrder, number: number) => number >= order.asked

export const openingAnother = (order: LoadOrder): LoadOrder => ({ ...order, openingSince: order.asked })

/** For another month from the server. News since it was asked for may not be in it. */
export const openedAnother = ({ asked, openingSince }: LoadOrder, kept: boolean): LoadOrder => ({
  asked,
  shown: kept ? KEPT : (openingSince ?? asked),
  saving: false,
  openingSince: null,
})

/** For the same month from the server again. What was asked for is still to come. */
export const refreshed = (order: LoadOrder, kept: boolean): LoadOrder => (kept ? { ...order, shown: KEPT } : order)
