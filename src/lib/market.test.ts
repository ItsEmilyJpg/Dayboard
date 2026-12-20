// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  changeBetween,
  clearMarketCache,
  compareTransfer,
  currencyStartDay,
  currencyUrl,
  fetchStock,
  isCurrencyCode,
  isDayKey,
  isValidSymbol,
  parseFrankfurter,
  parseYahooChart,
  pointsFrom,
  rateOn,
  stockUrl
} from "./market"

const yahoo = {
  chart: {
    result: [
      {
        meta: {
          symbol: "ANT",
          currency: "USD",
          regularMarketPrice: 121.64,
          chartPreviousClose: 111.5
        },
        timestamp: [1000, 2000, 3000, 4000],
        indicators: { quote: [{ close: [100, null, 110, 120] }] }
      }
    ]
  }
}

const frankfurter = [
  { date: "2026-12-04", base: "THB", quote: "CZK", rate: 0.6633 },
  { date: "2026-12-07", base: "THB", quote: "CZK", rate: 0.663 },
  { date: "2026-12-08", base: "THB", quote: "CZK", rate: 0.66457 }
]

describe("parseYahooChart", () => {
  it("drops bars without a close and prices from the market price", () => {
    const quote = parseYahooChart(yahoo, "1m")

    expect(quote?.points.map((point) => point.value)).toEqual([100, 110, 120])
    expect(quote?.price).toBe(121.64)
    expect(quote?.currency).toBe("USD")
  })

  it("measures a day from yesterday's close and longer periods from the first close", () => {
    expect(parseYahooChart(yahoo, "1d")?.reference).toBe(111.5)
    expect(parseYahooChart(yahoo, "6m")?.reference).toBe(100)
  })

  it("answers null for anything that is not a chart", () => {
    expect(parseYahooChart(null, "1m")).toBeNull()
    expect(parseYahooChart({ chart: { result: null } }, "1m")).toBeNull()
    expect(parseYahooChart({ chart: { result: [{ meta: {}, timestamp: [] }] } }, "1m")).toBeNull()
  })
})

describe("parseFrankfurter", () => {
  it("reads rows in date order and skips malformed ones", () => {
    const points = parseFrankfurter([frankfurter[2], { date: "nope", rate: 1 }, frankfurter[0]])

    expect(points.map((point) => point.value)).toEqual([0.6633, 0.66457])
  })

  it("is empty for a body that is not a list", () => {
    expect(parseFrankfurter({ message: "not found" })).toEqual([])
  })
})

describe("rateOn", () => {
  const points = parseFrankfurter(frankfurter)

  it("takes the last rate at or before the day, since nothing is published at weekends", () => {
    expect(rateOn(points, "2026-12-06")?.value).toBe(0.6633)
    expect(rateOn(points, "2026-12-08")?.value).toBe(0.66457)
  })

  it("takes the first rate for a day before the data starts", () => {
    expect(rateOn(points, "2026-01-01")?.value).toBe(0.6633)
  })
})

describe("pointsFrom", () => {
  it("keeps only the days from the start", () => {
    expect(pointsFrom(parseFrankfurter(frankfurter), "2026-12-07")).toHaveLength(2)
  })
})

describe("compareTransfer", () => {
  it("is negative when sending now costs fewer crowns than it would have", () => {
    const { nowCzk, thenCzk, differenceCzk } = compareTransfer(800_000, 0.66, 0.65)

    expect(nowCzk).toBeCloseTo(520_000)
    expect(thenCzk).toBeCloseTo(528_000)
    expect(differenceCzk).toBeCloseTo(-8_000)
  })

  it("is positive when the baht has risen", () => {
    expect(compareTransfer(800_000, 0.65, 0.66).differenceCzk).toBeCloseTo(8_000)
  })
})

describe("changeBetween", () => {
  it("gives the change and its ratio, and survives a zero reference", () => {
    expect(changeBetween(100, 110)).toEqual({ amount: 10, ratio: 0.1 })
    expect(changeBetween(0, 5).ratio).toBe(0)
  })
})

describe("symbols and days", () => {
  it("accepts tickers and refuses anything that would change the URL", () => {
    expect(isValidSymbol("ant")).toBe(true)
    expect(isValidSymbol("BRK-B")).toBe(true)
    expect(isValidSymbol("A/../B")).toBe(false)
    expect(isValidSymbol("")).toBe(false)
    expect(stockUrl(" ant ", "1m")).toContain("/chart/ANT?range=1mo&interval=1d")
  })

  it("knows a day key from other text", () => {
    expect(isDayKey("2026-12-14")).toBe(true)
    expect(isDayKey("14.12.2026")).toBe(false)
    expect(isDayKey(20261214)).toBe(false)
  })

  it("counts the period back from today", () => {
    expect(currencyStartDay("1w", new Date(2026, 11, 14))).toBe("2026-12-07")
  })
})

describe("fetchStock", () => {
  beforeEach(() => {
    clearMarketCache()
    localStorage.clear()
  })

  const reply = (body: unknown, ok = true) =>
    vi.fn(() =>
      Promise.resolve({ ok, status: ok ? 200 : 429, json: () => Promise.resolve(body) })
    ) as unknown as typeof fetch

  it("reuses a fresh answer instead of asking again", async () => {
    const fetchImpl = reply(yahoo)

    await fetchStock("ANT", "1m", fetchImpl, 1_000)
    const second = await fetchStock("ANT", "1m", fetchImpl, 2_000)

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(second.stale).toBe(false)
  })

  it("falls back to the last answer, marked stale, when the source refuses", async () => {
    await fetchStock("ANT", "1m", reply(yahoo), 1_000)
    const later = await fetchStock("ANT", "1m", reply({}, false), 1_000 + 3_600_000)

    expect(later.stale).toBe(true)
    expect(later.data.price).toBe(121.64)
  })

  it("throws when there is nothing to fall back on", async () => {
    await expect(fetchStock("ANT", "1m", reply({}, false), 1_000)).rejects.toThrow()
  })

  it("refuses a ticker that is not one without asking the network", async () => {
    const fetchImpl = reply(yahoo)

    await expect(fetchStock("a b", "1m", fetchImpl)).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe("currency pairs", () => {
  it("asks for the pair it is given", () => {
    expect(currencyUrl("EUR", "CZK", "2026-06-18")).toBe(
      "https://api.frankfurter.dev/v2/rates?base=EUR&quotes=CZK&from=2026-06-18"
    )
  })

  it("takes only three upper-case letters for a code", () => {
    expect(isCurrencyCode("USD")).toBe(true)
    expect(isCurrencyCode("usd")).toBe(false)
    expect(isCurrencyCode("US")).toBe(false)
    expect(isCurrencyCode(undefined)).toBe(false)
  })
})
