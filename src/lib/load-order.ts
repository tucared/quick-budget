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
}

let last = 0
export const nextNumber = () => ++last

/** For what the server sent. */
export const startOrder = (): LoadOrder => ({ asked: 0, shown: 0 })

/** With what is shown older than any load: numbers start at 1. */
export const outdated = (order: LoadOrder): LoadOrder => ({ ...order, shown: -1 })

/** Whether something newer was asked for than what is shown. */
export const isBehind = ({ asked, shown }: LoadOrder) => shown < asked

export const askedFor = (order: LoadOrder, number: number): LoadOrder => ({
  ...order,
  asked: Math.max(order.asked, number),
})

/** With the answer to a load shown, or null when a newer one already is. */
export const answered = (order: LoadOrder, number: number): LoadOrder | null =>
  number > order.shown ? { ...order, shown: number } : null

/** Whether nothing newer was asked for: only then is it worth telling that it failed. */
export const isNewest = (order: LoadOrder, number: number) => number >= order.asked
