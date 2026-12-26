import { describe, it, expect } from "vitest"
import { isFinalRate, rateDay } from "./exchange-rates"

describe("rateDay", () => {
  const now = new Date("2026-06-10T09:00:00Z") // a Wednesday

  it.each([
    ["2026-06-05", "2026-06-05", "a working day itself"],
    ["2026-06-06", "2026-06-05", "Friday for a Saturday"],
    ["2026-06-07", "2026-06-05", "Friday for a Sunday"],
    ["2026-03-01", "2026-02-27", "Friday in the month before"],
    ["2023-01-01", "2022-12-30", "Friday in the year before"],
    ["2026-06-10", "2026-06-10", "today"],
    ["2026-06-11", "2026-06-10", "today, for a member who is a day ahead"],
    ["2030-01-01", "2026-06-10", "today, for a date far ahead"],
  ])("of %s is %s: %s", (date, day) => {
    expect(rateDay(date, now)).toBe(day)
  })

  it("is Friday for a date ahead when today is in the weekend", () => {
    expect(rateDay("2026-06-08", new Date("2026-06-07T22:30:00Z"))).toBe("2026-06-05")
  })
})

describe("isFinalRate", () => {
  it("is final as soon as it is published for the day itself", () => {
    expect(isFinalRate("2026-06-10", "2026-06-10", new Date("2026-06-10T15:05:00Z"))).toBe(true)
  })

  it("is not final while the day's own publication can still come", () => {
    expect(isFinalRate("2026-06-10", "2026-06-09", new Date("2026-06-10T09:00:00Z"))).toBe(false)
  })

  it("is not final the day after, when the answer can be a cached one from before the publication", () => {
    expect(isFinalRate("2026-06-10", "2026-06-09", new Date("2026-06-11T23:59:59Z"))).toBe(false)
  })

  it("is final for a bank holiday, two days later", () => {
    expect(isFinalRate("2025-12-25", "2025-12-24", new Date("2025-12-27T00:00:00Z"))).toBe(true)
  })
})
