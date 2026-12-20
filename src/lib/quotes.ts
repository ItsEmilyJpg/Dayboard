// Helpers for the quote widget's master list, rotation, and ratings.

import { DAYS_PER_WEEK, startOfWeek, toDayKey } from "./habit"

// Split editor text into one quote per line, preserving what the user typed so editing stays natural.
// Blank lines are cleaned out at display time.
export const textToQuotes = (text: string): string[] => text.split("\n")

export const quotesToText = (quotes: string[]): string => quotes.join("\n")

// The list actually shown: trimmed, with empty lines removed.
export const cleanQuotes = (quotes: string[]): string[] =>
  quotes.map((quote) => quote.trim()).filter((quote) => quote.length > 0)

// A whole-day number in local time, so the daily quote is stable across reloads on the same calendar day and advances at local midnight.
const localDayNumber = (now: Date): number =>
  Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000)

// Deterministic index into the list for "daily" rotation.
export const dailyQuoteIndex = (now: Date, length: number): number => {
  if (length <= 0) {
    return 0
  }

  return ((localDayNumber(now) % length) + length) % length
}

// ── Ratings ─────────────────────────────────────────────────────────────────
// A quote can be rated for the day it is shown on: it fits today, it's so-so, or it doesn't.
// One rating a day, of the quote shown that day, so the history reads as how the days went as much as how the lines landed.

/** +1 fits today, 0 so-so, -1 not today. */
export type QuoteScore = -1 | 0 | 1

/**
 * One rated day: its local day key (YYYY-MM-DD), the score, and the key of the quote it was given to (see `quoteKey`).
 * A tuple rather than an object because a card's settings share chrome.storage.sync's 8 KB per-item cap with its quote list, and named fields would more than double what each day costs.
 */
export type QuoteRating = [day: string, score: QuoteScore, quote: string]

// Twelve weeks of daily ratings, about 2.3 KB: long enough to see a trend, short enough to leave the quote list most of the card's room.
export const MAX_RATINGS = 84

export const QUOTE_SCORES: { score: QuoteScore; label: string }[] = [
  { score: 1, label: "Fits today" },
  { score: 0, label: "So-so" },
  { score: -1, label: "Not today" }
]

export const scoreLabel = (score: QuoteScore): string =>
  QUOTE_SCORES.find((option) => option.score === score)?.label ?? ""

// A short, stable key for a quote's text (32-bit FNV-1a in base 36), so a rating remembers which line it was for without storing the line again.
// The text is trimmed first, as it is on the card, so a stray space added in the editor doesn't orphan a quote's ratings.
export const quoteKey = (quote: string): string => {
  let hash = 0x811c9dc5

  for (const char of quote.trim()) {
    hash ^= char.codePointAt(0)!
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(36)
}

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const isScore = (value: unknown): value is QuoteScore => value === 1 || value === 0 || value === -1

// One entry a day, oldest first, the most recent MAX_RATINGS kept.
// Day keys sort chronologically as strings.
const prune = (ratings: QuoteRating[]): QuoteRating[] => {
  const byDay = new Map<string, QuoteRating>()
  ratings.forEach((rating) => byDay.set(rating[0], rating))

  return [...byDay.values()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-MAX_RATINGS)
}

// Whatever a stored or imported card carries is read down to well-formed entries, so a hand-edited file can't put something on the card it can't draw.
export const normalizeRatings = (value: unknown): QuoteRating[] =>
  Array.isArray(value)
    ? prune(
        value.filter(
          (entry): entry is QuoteRating =>
            Array.isArray(entry) &&
            entry.length === 3 &&
            typeof entry[0] === "string" &&
            DAY_KEY_PATTERN.test(entry[0]) &&
            isScore(entry[1]) &&
            typeof entry[2] === "string"
        )
      )
    : []

// Today's rating of the quote on screen, or null.
// A rating given today to another quote (a card that picks a new one each time a tab opens) doesn't carry over to this one.
export const ratingFor = (
  ratings: QuoteRating[] | undefined,
  now: Date,
  quote: string
): QuoteScore | null => {
  const today = ratings?.find((rating) => rating[0] === toDayKey(now))

  return today && today[2] === quoteKey(quote) ? today[1] : null
}

// Rate the quote on screen for today, replacing whatever today held; the same score again takes the rating back.
export const rateQuote = (
  ratings: QuoteRating[] | undefined,
  now: Date,
  quote: string,
  score: QuoteScore
): QuoteRating[] => {
  const day = toDayKey(now)
  const others = (ratings ?? []).filter((rating) => rating[0] !== day)

  return ratingFor(ratings, now, quote) === score
    ? prune(others)
    : prune([...others, [day, score, quoteKey(quote)]])
}

export const RATING_WEEKS = Math.ceil(MAX_RATINGS / DAYS_PER_WEEK)

export interface RatingWeek {
  /** The Monday the week starts on, like a habit's week. */
  days: Date[]
  ratings: QuoteRating[]
}

// The last `weeks` weeks up to this one, oldest first, each with the ratings its days were given.
// A week rather than a day to a column: a day holds one of three marks, which twelve weeks of reads as noise, while a week's split says how that week went.
export const ratingWeeks = (
  ratings: QuoteRating[] | undefined,
  now: Date,
  weeks = RATING_WEEKS
): RatingWeek[] => {
  const thisWeek = startOfWeek(now)

  return Array.from({ length: weeks }, (_, index) => {
    const start = new Date(thisWeek)
    start.setDate(start.getDate() - (weeks - 1 - index) * DAYS_PER_WEEK)
    const days = Array.from({ length: DAYS_PER_WEEK }, (_, day) => {
      const date = new Date(start)
      date.setDate(date.getDate() + day)
      return date
    })
    const keys = new Set(days.map(toDayKey))

    return { days, ratings: (ratings ?? []).filter((rating) => keys.has(rating[0])) }
  })
}

export interface ScoreTally {
  fits: number
  soSo: number
  notToday: number
}

export const tallyScores = (ratings: QuoteRating[]): ScoreTally => ({
  fits: ratings.filter((rating) => rating[1] === 1).length,
  soSo: ratings.filter((rating) => rating[1] === 0).length,
  notToday: ratings.filter((rating) => rating[1] === -1).length
})

export interface QuoteTally extends ScoreTally {
  quote: string
  count: number
  /** The mean score, from -1 to 1. */
  average: number
}

// How each quote still on the list has been rated, best received first.
// Ratings of quotes since taken off the list stay in the timeline but have no line to put here.
export const tallyByQuote = (
  ratings: QuoteRating[] | undefined,
  quotes: string[]
): QuoteTally[] => {
  const seen = new Set<string>()

  return cleanQuotes(quotes)
    .flatMap((quote) => {
      const key = quoteKey(quote)

      if (seen.has(key)) {
        return []
      }

      seen.add(key)
      const rated = (ratings ?? []).filter((rating) => rating[2] === key)

      if (rated.length === 0) {
        return []
      }

      const sum = rated.reduce((total, rating) => total + rating[1], 0)

      return [{ quote, count: rated.length, average: sum / rated.length, ...tallyScores(rated) }]
    })
    .sort((a, b) => b.average - a.average || b.count - a.count)
}

// The quote a rating was given to, if it is still on the list.
export const quoteForKey = (quotes: string[], key: string): string | null =>
  cleanQuotes(quotes).find((quote) => quoteKey(quote) === key) ?? null
