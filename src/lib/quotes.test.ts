import { describe, expect, it } from "vitest"

import {
  cleanQuotes,
  dailyQuoteIndex,
  MAX_RATINGS,
  normalizeRatings,
  quoteForKey,
  quoteKey,
  quotesToText,
  rateQuote,
  ratingFor,
  ratingWeeks,
  tallyByQuote,
  tallyScores,
  textToQuotes,
  type QuoteRating
} from "./quotes"

describe("textToQuotes / quotesToText", () => {
  it("round-trips multi-line text without dropping blank lines", () => {
    const text = "first\n\nsecond"
    expect(quotesToText(textToQuotes(text))).toBe(text)
  })
})

describe("cleanQuotes", () => {
  it("trims entries and removes blank lines", () => {
    expect(cleanQuotes(["  hello ", "", "   ", "world"])).toEqual(["hello", "world"])
  })
})

describe("dailyQuoteIndex", () => {
  it("is stable for the same calendar day", () => {
    const morning = new Date(2026, 0, 1, 8, 0, 0)
    const evening = new Date(2026, 0, 1, 23, 0, 0)

    expect(dailyQuoteIndex(morning, 5)).toBe(dailyQuoteIndex(evening, 5))
  })

  it("advances by one each day and wraps around the list", () => {
    const length = 3
    const indices = Array.from({ length: length + 1 }, (_, offset) =>
      dailyQuoteIndex(new Date(2026, 0, 1 + offset, 12, 0, 0), length)
    )

    // Every quote gets its day before any comes back, and the day after the last one starts the list over.
    expect(new Set(indices.slice(0, length)).size).toBe(length)
    indices.slice(1).forEach((index, day) => {
      expect(index).toBe((indices[day]! + 1) % length)
    })
    expect(indices[length]).toBe(indices[0])
  })

  it("turns over at local midnight, including the short day of a DST change", () => {
    // America/Chicago springs forward on 2026-03-08, so that day is 23 hours long.
    const lateSaturday = new Date(2026, 2, 7, 23, 59, 0)
    const earlySunday = new Date(2026, 2, 8, 0, 1, 0)
    const lateSunday = new Date(2026, 2, 8, 23, 59, 0)
    const earlyMonday = new Date(2026, 2, 9, 0, 1, 0)

    expect(dailyQuoteIndex(earlySunday, 5)).toBe((dailyQuoteIndex(lateSaturday, 5) + 1) % 5)
    expect(dailyQuoteIndex(lateSunday, 5)).toBe(dailyQuoteIndex(earlySunday, 5))
    expect(dailyQuoteIndex(earlyMonday, 5)).toBe((dailyQuoteIndex(lateSunday, 5) + 1) % 5)
  })

  it("returns 0 for an empty list", () => {
    expect(dailyQuoteIndex(new Date(), 0)).toBe(0)
  })
})

describe("quoteKey", () => {
  it("is short, stable, and ignores the spaces the card trims", () => {
    expect(quoteKey("Quiet days still count.")).toBe(quoteKey("  Quiet days still count. "))
    expect(quoteKey("Quiet days still count.")).not.toBe(quoteKey("Quiet days still count"))
    expect(quoteKey("Dej si pauzu dřív, než ti dojde šťáva.")).toMatch(/^[0-9a-z]{1,7}$/)
  })
})

describe("rating a quote", () => {
  const morning = new Date(2026, 11, 20, 9, 0, 0)
  const evening = new Date(2026, 11, 20, 21, 0, 0)

  it("records today's score against the quote on screen", () => {
    const ratings = rateQuote(undefined, morning, "One small thing.", 1)

    expect(ratings).toEqual([["2026-12-20", 1, quoteKey("One small thing.")]])
    expect(ratingFor(ratings, evening, "One small thing.")).toBe(1)
  })

  it("keeps one rating a day, replacing it, and takes it back when pressed again", () => {
    const fits = rateQuote(undefined, morning, "One small thing.", 1)
    const soSo = rateQuote(fits, evening, "One small thing.", 0)

    expect(soSo).toEqual([["2026-12-20", 0, quoteKey("One small thing.")]])
    expect(rateQuote(soSo, evening, "One small thing.", 0)).toEqual([])
  })

  it("doesn't carry today's rating over to another quote", () => {
    const ratings = rateQuote(undefined, morning, "One small thing.", -1)

    expect(ratingFor(ratings, morning, "Quiet days still count.")).toBeNull()
    // Rating the quote now on screen replaces the day's rating rather than adding a second.
    expect(rateQuote(ratings, morning, "Quiet days still count.", 1)).toEqual([
      ["2026-12-20", 1, quoteKey("Quiet days still count.")]
    ])
  })

  it("keeps only the most recent twelve weeks of ratings", () => {
    let ratings: QuoteRating[] = []

    for (let day = 0; day < MAX_RATINGS + 10; day += 1) {
      ratings = rateQuote(ratings, new Date(2026, 0, 1 + day, 12), "One", 1)
    }

    expect(ratings).toHaveLength(MAX_RATINGS)
    expect(ratings[0]![0]).toBe("2026-01-11")
  })
})

describe("normalizeRatings", () => {
  it("keeps well-formed entries, one a day, oldest first", () => {
    expect(
      normalizeRatings([
        ["2026-12-20", 1, "b"],
        ["2026-12-19", -1, "a"],
        ["2026-12-20", 0, "c"],
        ["2026-12-18", 2, "a"],
        ["yesterday", 1, "a"],
        { day: "2026-12-17" },
        "2026-12-16"
      ])
    ).toEqual([
      ["2026-12-19", -1, "a"],
      ["2026-12-20", 0, "c"]
    ])
  })

  it("reads anything that isn't a list as no ratings", () => {
    expect(normalizeRatings("nope")).toEqual([])
    expect(normalizeRatings(undefined)).toEqual([])
  })
})

describe("rating statistics", () => {
  const quotes = ["Fits.", "Mixed.", "  ", "Unrated."]
  const ratings: QuoteRating[] = [
    ["2026-12-07", 1, quoteKey("Fits.")],
    ["2026-12-08", -1, quoteKey("Mixed.")],
    ["2026-12-14", 1, quoteKey("Mixed.")],
    ["2026-12-15", 0, quoteKey("Mixed.")],
    ["2026-12-20", 1, quoteKey("Fits.")],
    ["2026-12-01", -1, quoteKey("Since removed.")]
  ]

  it("splits the last weeks Monday to Sunday, this week last", () => {
    const weeks = ratingWeeks(ratings, new Date(2026, 11, 20, 18), 3)

    expect(weeks.map((week) => week.days[0]!.getDate())).toEqual([30, 7, 14])
    expect(weeks.map((week) => tallyScores(week.ratings))).toEqual([
      { fits: 0, soSo: 0, notToday: 1 },
      { fits: 1, soSo: 0, notToday: 1 },
      { fits: 2, soSo: 1, notToday: 0 }
    ])
  })

  it("tallies each quote still on the list, best received first", () => {
    expect(tallyByQuote(ratings, quotes)).toEqual([
      { quote: "Fits.", count: 2, average: 1, fits: 2, soSo: 0, notToday: 0 },
      { quote: "Mixed.", count: 3, average: 0, fits: 1, soSo: 1, notToday: 1 }
    ])
  })

  it("finds the quote a rating was given to while it is on the list", () => {
    expect(quoteForKey(quotes, quoteKey("Mixed."))).toBe("Mixed.")
    expect(quoteForKey(quotes, quoteKey("Since removed."))).toBeNull()
  })
})
