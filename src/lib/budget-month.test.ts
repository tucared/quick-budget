import { describe, expect, it } from "vitest"
import { isStale, nextBudgetMonth, startBudgetMonth, type BudgetMonth, type MonthAmounts, type MonthEvent } from "@/lib/budget-month"
import type { BudgetSummary, MonthlyBudgetTarget } from "@/lib/types"

const JAN = "2026-01-01"
const FEB = "2026-02-01"

/** Amounts to recognise by the allocation of their one category. */
const amounts = (allocated: number): MonthAmounts => ({
  budgets: [{ allocated_amount: allocated } as BudgetSummary],
  allowances: [],
  target: null,
  template: { targetAmount: null, categories: [] },
  expenses: [],
})

const january = (kept = false) => startBudgetMonth(JAN, amounts(100), kept)
const after = (from: BudgetMonth, ...events: MonthEvent[]) =>
  events.reduce((now, event) => nextBudgetMonth(now, { ...event, budgetMonth: from.budgetMonth }), from)
const sent = (now: BudgetMonth, budgetMonth: string, allocated: number, kept = false) =>
  nextBudgetMonth(now, { type: "fromServer", budgetMonth, amounts: amounts(allocated), kept })
/** What the page shows, and whether the editor must wait. */
const seen = (month: BudgetMonth) => [month.budgets[0].allocated_amount, isStale(month) ? "old" : "newest"]

const news = (number: number): MonthEvent => ({ type: "news", number })
const asked = (number: number): MonthEvent => ({ type: "asked", number })
const answer = (number: number, allocated: number): MonthEvent => ({ type: "answered", number, amounts: amounts(allocated) })
const failed = (number: number): MonthEvent => ({ type: "failed", number, error: "No connection" })

describe("a month loaded again", () => {
  it("is old from the news until the answer to a reload asked for after it", () => {
    expect(seen(january())).toEqual([100, "newest"])
    expect(seen(after(january(), news(1)))).toEqual([100, "old"])
    expect(seen(after(january(), news(1), asked(2)))).toEqual([100, "old"])
    expect(seen(after(january(), news(1), asked(2), answer(2, 130)))).toEqual([130, "newest"])
  })

  it("shows an answer from before the news, but as old", () => {
    expect(seen(after(january(), asked(1), news(2), answer(1, 130)))).toEqual([130, "old"])
  })

  it("never goes back to an older answer", () => {
    expect(seen(after(january(), asked(1), asked(2), answer(2, 140), answer(1, 130)))).toEqual([140, "newest"])
  })

  it("keeps its amounts when the reload fails, and tells until the next one", () => {
    const now = after(january(), asked(1), failed(1))
    expect(seen(now)).toEqual([100, "old"])
    expect(now.error).toBe("No connection")
    expect(after(now, asked(2)).error).toBe("")
  })

  it("doesn't tell of a failure when a newer reload is under way", () => {
    expect(after(january(), asked(1), asked(2), failed(1)).error).toBe("")
  })
})

describe("an own save", () => {
  it("leaves the month old until a reload asked for after it", () => {
    const saving = after(january(), asked(1), { type: "saving" }, answer(1, 100))
    expect(seen(saving)).toEqual([100, "old"])
    expect(seen(after(saving, { type: "saved" }, asked(2)))).toEqual([100, "old"])
    expect(seen(after(saving, { type: "saved" }, asked(2), answer(2, 120)))).toEqual([120, "newest"])
  })
})

describe("the same month from the server again", () => {
  it("replaces the amounts, and still waits for the reload under way", () => {
    expect(seen(sent(january(), JAN, 110))).toEqual([110, "newest"])
    const now = sent(after(january(), asked(1)), JAN, 110)
    expect(seen(now)).toEqual([110, "old"])
    expect(seen(after(now, answer(1, 130)))).toEqual([130, "newest"])
  })
})

describe("another month", () => {
  const openFebruary = (from: BudgetMonth, kept = false) => sent(after(from, { type: "openingAnother" }), FEB, 200, kept)

  it("has nothing of the month before, nor its error", () => {
    const withTarget = { ...amounts(100), target: { target_amount: 500 } as MonthlyBudgetTarget }
    const now = openFebruary(after(startBudgetMonth(JAN, withTarget, false), asked(1), failed(1)))
    expect(now).toMatchObject({ ...amounts(200), budgetMonth: FEB, error: "", saving: false })
    expect(seen(now)).toEqual([200, "newest"])
  })

  it("ignores what comes late for the month before", () => {
    const now = openFebruary(after(january(), asked(1)))
    for (const event of [answer(1, 130), failed(1), asked(2), news(2), { type: "saving" } as const]) {
      expect(nextBudgetMonth(now, { ...event, budgetMonth: JAN })).toBe(now)
    }
  })

  it("is old when there was news while it opened", () => {
    expect(seen(sent(after(january(), { type: "openingAnother" }, news(1)), FEB, 200))).toEqual([200, "old"])
  })

  it("ignores an answer from an earlier visit", () => {
    const back = sent(after(openFebruary(after(january(), asked(1))), { type: "openingAnother" }), JAN, 150)
    expect(seen(after(back, answer(1, 130)))).toEqual([150, "newest"])
  })
})

describe("a page that Next kept", () => {
  it("is old until a reload, whichever way it comes on screen", () => {
    expect(seen(january(true))).toEqual([100, "old"])
    expect(seen(sent(january(), JAN, 90, true))).toEqual([90, "old"])
    const back = sent(january(), FEB, 200, true)
    expect(seen(back)).toEqual([200, "old"])
    expect(seen(after(back, asked(1), answer(1, 210)))).toEqual([210, "newest"])
  })
})
