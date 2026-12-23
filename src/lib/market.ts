import { toDayKey } from "./habit"
import type { CurrencyPeriod, StockPeriod } from "./types"

// Quotes come straight from the browser to two public sources, with no key and no server of ours in between:
// Yahoo Finance's chart endpoint for stocks, and Frankfurter (European Central Bank and other central-bank rates) for currency pairs.
// Both hosts are listed in the manifest's `host_permissions`; nothing else leaves the page.

export interface SeriesPoint {
  /** Epoch milliseconds. */
  t: number
  value: number
}

export const STOCK_PERIODS: readonly StockPeriod[] = ["1d", "1w", "1m", "6m", "1y"]
export const CURRENCY_PERIODS: readonly CurrencyPeriod[] = ["1w", "1m", "3m", "6m", "1y"]

export const PERIOD_LABELS: Record<StockPeriod | CurrencyPeriod, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
  "3m": "3M",
  "6m": "6M",
  "1y": "1Y"
}

export const DEFAULT_SYMBOL = "ANT"
export const DEFAULT_AMOUNT_THB = 800_000
export const DEFAULT_FROM = "THB"
export const DEFAULT_TO = "CZK"

// The currencies Frankfurter publishes rates for, which is what the card can chart.
export const CURRENCY_CODES: readonly string[] = [
  "AUD",
  "BRL",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "EUR",
  "GBP",
  "HKD",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "ISK",
  "JPY",
  "KRW",
  "MXN",
  "MYR",
  "NOK",
  "NZD",
  "PHP",
  "PLN",
  "RON",
  "SEK",
  "SGD",
  "THB",
  "TRY",
  "USD",
  "ZAR"
]

const CODE_PATTERN = /^[A-Z]{3}$/

export const isCurrencyCode = (value: unknown): value is string =>
  typeof value === "string" && CODE_PATTERN.test(value)

const YAHOO_RANGES: Record<StockPeriod, { range: string; interval: string }> = {
  "1d": { range: "1d", interval: "5m" },
  "1w": { range: "5d", interval: "30m" },
  "1m": { range: "1mo", interval: "1d" },
  "6m": { range: "6mo", interval: "1d" },
  "1y": { range: "1y", interval: "1d" }
}

const CURRENCY_DAYS: Record<CurrencyPeriod, number> = {
  "1w": 7,
  "1m": 30,
  "3m": 91,
  "6m": 182,
  "1y": 365
}

const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9.^=-]{0,11}$/
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const normalizeSymbol = (value: string): string => value.trim().toUpperCase()

export const isValidSymbol = (value: string): boolean => SYMBOL_PATTERN.test(normalizeSymbol(value))

export const isDayKey = (value: unknown): value is string =>
  typeof value === "string" &&
  DAY_PATTERN.test(value) &&
  !Number.isNaN(new Date(`${value}T12:00:00`).getTime())

// A local noon, so a day key reads as the same calendar day in any zone the board is opened in.
const dayKeyToTime = (day: string): number => new Date(`${day}T12:00:00`).getTime()

export const currencyStartDay = (period: CurrencyPeriod, today = new Date()): string => {
  const start = new Date(today)
  start.setDate(start.getDate() - CURRENCY_DAYS[period])
  return toDayKey(start)
}

// --- Fetching, with a small cache -------------------------------------------------------------

const CACHE_PREFIX = "dayboard-market:"
const FRESH_MS = 10 * 60 * 1000

interface CacheEntry {
  at: number
  body: unknown
}

const memory = new Map<string, CacheEntry>()

const readStored = (key: string): CacheEntry | null => {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    const parsed = raw ? (JSON.parse(raw) as Partial<CacheEntry>) : null

    return parsed && typeof parsed.at === "number" && "body" in parsed
      ? { at: parsed.at, body: parsed.body }
      : null
  } catch {
    return null
  }
}

const writeStored = (key: string, entry: CacheEntry) => {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry))
  } catch {
    // A full or unavailable localStorage only costs a request next time.
  }
}

export interface Fetched<T> {
  data: T
  /** When the numbers were fetched. */
  at: number
  /** True when the source could not be reached and the last answer is shown instead. */
  stale: boolean
}

// A new tab is a new page, so memory alone would ask the source on every tab; the last answer is kept in localStorage for ten minutes.
// If the source can't be reached (offline, or it refuses for a while) the last answer is better than a blank card, and says it is old.
// `load` makes the request and returns what is worth keeping, which must survive JSON (it goes to localStorage).
// A source that answers "sign in" is not an outage: that error is raised past the cache, so a stale answer never hides that the session has ended.
export const cached = async <T>(
  key: string,
  load: () => Promise<T>,
  now: number,
  freshMs = FRESH_MS
): Promise<Fetched<T>> => {
  const known = memory.get(key) ?? readStored(key)

  if (known && now - known.at < freshMs) {
    return { data: known.body as T, at: known.at, stale: false }
  }

  try {
    const entry = { at: now, body: (await load()) as unknown }
    memory.set(key, entry)
    writeStored(key, entry)

    return { data: entry.body as T, at: entry.at, stale: false }
  } catch (error) {
    if (known && !(error instanceof SignInRequired)) {
      return { data: known.body as T, at: known.at, stale: true }
    }

    throw error
  }
}

// The source wants a session this browser doesn't have.
export class SignInRequired extends Error {
  constructor(message = "Sign in first.") {
    super(message)
    this.name = "SignInRequired"
  }
}

const cachedJson = (url: string, fetchImpl: typeof fetch, now: number): Promise<Fetched<unknown>> =>
  cached(
    url,
    async () => {
      const response = await fetchImpl(url)

      if (!response.ok) {
        throw new Error(`${response.status}`)
      }

      return (await response.json()) as unknown
    },
    now
  )

export const clearMarketCache = () => {
  memory.clear()
}

// --- Stocks -----------------------------------------------------------------------------------

export interface StockQuote {
  symbol: string
  currency: string
  /** Latest price. */
  price: number
  /** What the period's change is measured from: yesterday's close for a day, the first close of the period otherwise. */
  reference: number
  points: SeriesPoint[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

export const parseYahooChart = (body: unknown, period: StockPeriod): StockQuote | null => {
  const chart = isRecord(body) ? body["chart"] : null
  const results = isRecord(chart) ? chart["result"] : null
  const result: unknown = Array.isArray(results) ? results[0] : null

  if (!isRecord(result)) {
    return null
  }

  const meta = isRecord(result["meta"]) ? result["meta"] : {}
  const stamps = Array.isArray(result["timestamp"]) ? (result["timestamp"] as unknown[]) : []
  const indicators = isRecord(result["indicators"]) ? result["indicators"] : {}
  const quotes = Array.isArray(indicators["quote"]) ? (indicators["quote"] as unknown[]) : []
  const closes = isRecord(quotes[0]) && Array.isArray(quotes[0]["close"]) ? quotes[0]["close"] : []

  const points: SeriesPoint[] = []
  stamps.forEach((stamp, index) => {
    const close: unknown = closes[index]

    // Yahoo leaves a null where a bar has no trade.
    if (finite(stamp) && finite(close)) {
      points.push({ t: stamp * 1000, value: close })
    }
  })

  const last = points[points.length - 1]
  const price = finite(meta["regularMarketPrice"]) ? meta["regularMarketPrice"] : last?.value

  if (price === undefined || !last) {
    return null
  }

  const previousClose = finite(meta["chartPreviousClose"]) ? meta["chartPreviousClose"] : undefined

  return {
    symbol: typeof meta["symbol"] === "string" ? meta["symbol"] : "",
    currency: typeof meta["currency"] === "string" ? meta["currency"] : "USD",
    price,
    reference: period === "1d" && previousClose !== undefined ? previousClose : points[0]!.value,
    points
  }
}

export const stockUrl = (symbol: string, period: StockPeriod): string => {
  const { range, interval } = YAHOO_RANGES[period]

  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(normalizeSymbol(symbol))}?range=${range}&interval=${interval}`
}

export const fetchStock = async (
  symbol: string,
  period: StockPeriod,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<Fetched<StockQuote>> => {
  if (!isValidSymbol(symbol)) {
    throw new Error("That doesn’t look like a ticker.")
  }

  const fetched = await cachedJson(stockUrl(symbol, period), fetchImpl, now)
  const quote = parseYahooChart(fetched.data, period)

  if (!quote) {
    throw new Error(`No quotes for ${normalizeSymbol(symbol)}.`)
  }

  return { ...fetched, data: quote }
}

// --- Currency ---------------------------------------------------------------------------------

export const parseFrankfurter = (body: unknown): SeriesPoint[] => {
  if (!Array.isArray(body)) {
    return []
  }

  const points: SeriesPoint[] = []

  for (const row of body as unknown[]) {
    if (isRecord(row) && isDayKey(row["date"]) && finite(row["rate"])) {
      points.push({ t: dayKeyToTime(row["date"]), value: row["rate"] })
    }
  }

  return points.sort((a, b) => a.t - b.t)
}

export const currencyUrl = (base: string, quote: string, from: string): string =>
  `https://api.frankfurter.dev/v2/rates?base=${base}&quotes=${quote}&from=${from}`

// What one unit of `base` costs in `quote`, a day at a time, from the given day on.
export const fetchRates = async (
  base: string,
  quote: string,
  from: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<Fetched<SeriesPoint[]>> => {
  const fetched = await cachedJson(currencyUrl(base, quote, from), fetchImpl, now)
  const points = parseFrankfurter(fetched.data)

  if (points.length === 0) {
    throw new Error(`No ${base} rates for that range.`)
  }

  return { ...fetched, data: points }
}

// The part of a series from a day on, for drawing a chart of only the period it shows.
export const pointsFrom = (points: SeriesPoint[], day: string): SeriesPoint[] => {
  const at = dayKeyToTime(day)
  return points.filter((point) => point.t >= at)
}

// The rate on a day, or on the last day before it that has one: banks publish nothing at weekends.
// A day before the first rate gets the first.
export const rateOn = (points: SeriesPoint[], day: string): SeriesPoint | undefined => {
  const at = dayKeyToTime(day)
  let found: SeriesPoint | undefined

  for (const point of points) {
    if (point.t <= at) {
      found = point
    } else {
      break
    }
  }

  return found ?? points[0]
}

// --- Arithmetic -------------------------------------------------------------------------------

export interface Change {
  amount: number
  /** As a fraction: 0.05 is five percent. */
  ratio: number
}

export const changeBetween = (reference: number, current: number): Change => ({
  amount: current - reference,
  ratio: reference === 0 ? 0 : (current - reference) / reference
})

export interface TransferComparison {
  /** What the amount costs in crowns at today's rate. */
  nowCzk: number
  /** What it would have cost at the compared rate. */
  thenCzk: number
  /** Today's cost minus the earlier one: negative means sending now is cheaper, so the wait paid off. */
  differenceCzk: number
}

export const compareTransfer = (
  amount: number,
  thenRate: number,
  nowRate: number
): TransferComparison => ({
  nowCzk: amount * nowRate,
  thenCzk: amount * thenRate,
  differenceCzk: amount * (nowRate - thenRate)
})

// --- Formatting -------------------------------------------------------------------------------

export const formatMoney = (value: number, currency: string, digits?: number): string => {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      ...(digits === undefined
        ? {}
        : { minimumFractionDigits: digits, maximumFractionDigits: digits })
    }).format(value)
  } catch {
    return `${value.toFixed(digits ?? 2)} ${currency}`
  }
}

export const formatPercent = (ratio: number): string =>
  new Intl.NumberFormat(undefined, {
    style: "percent",
    signDisplay: "exceptZero",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(ratio)

export const formatRate = (value: number): string =>
  new Intl.NumberFormat(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(
    value
  )

// The year is left off a day in the current one when `short`, which keeps a verdict on one line.
export const formatDay = (day: string, short = false, today = new Date()): string => {
  const at = new Date(dayKeyToTime(day))
  const sameYear = at.getFullYear() === today.getFullYear()

  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    ...(short && sameYear ? {} : { year: "numeric" })
  }).format(at)
}
