// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"

import { SignInRequired, clearMarketCache } from "./market"
import {
  activityStats,
  buildActivityWeeks,
  fetchGithubActivity,
  fetchGitlabActivity,
  fetchGitlabAttention,
  intensityScale,
  normalizeHost,
  parseGithubContributions,
  parseGitlabCalendar,
  sumCounts,
  versusAverage
} from "./sources"

const githubHtml = `
  <table><tbody><tr>
    <td tabindex="0" data-date="2026-12-13" id="contribution-day-component-0-52" data-level="2" class="ContributionCalendar-day"></td>
    <td tabindex="0" data-date="2026-12-14" id="contribution-day-component-1-52" data-level="1" class="ContributionCalendar-day"></td>
    <td tabindex="0" data-date="2026-12-12" id="contribution-day-component-6-51" data-level="0" class="ContributionCalendar-day"></td>
  </tr></tbody></table>
  <tool-tip id="t1" for="contribution-day-component-0-52" popover="manual">12 contributions on December 13th.</tool-tip>
  <tool-tip id="t2" for="contribution-day-component-1-52" popover="manual">1 contribution on December 14th.</tool-tip>
  <tool-tip id="t3" for="contribution-day-component-6-51" popover="manual">No contributions on December 12th.</tool-tip>
  <tool-tip id="t4" for="somewhere-else" popover="manual">9 contributions on Nowhere.</tool-tip>
`

describe("parseGithubContributions", () => {
  it("pairs each tooltip with its cell's date, with no year in the text", () => {
    expect(parseGithubContributions(githubHtml)).toEqual({
      "2026-12-13": 12,
      "2026-12-14": 1,
      "2026-12-12": 0
    })
  })

  it("reads thousands separators and is empty for a page that is not the graph", () => {
    const html = `<td data-date="2026-01-02" id="contribution-day-component-0-0"></td><tool-tip for="contribution-day-component-0-0">1,204 contributions on January 2nd.</tool-tip>`

    expect(parseGithubContributions(html)).toEqual({ "2026-01-02": 1204 })
    expect(parseGithubContributions("<html>Not found</html>")).toEqual({})
  })
})

describe("parseGitlabCalendar", () => {
  it("keeps only day keys with numeric counts", () => {
    expect(parseGitlabCalendar({ "2026-12-14": 3, nope: 1, "2026-12-13": "x" })).toEqual({
      "2026-12-14": 3
    })
    expect(parseGitlabCalendar([1, 2])).toEqual({})
    expect(parseGitlabCalendar(null)).toEqual({})
  })
})

describe("normalizeHost", () => {
  it("reduces an address to its host and refuses what is not one", () => {
    expect(normalizeHost("https://GitLab.Example.com/dashboard?x=1")).toBe("gitlab.example.com")
    expect(normalizeHost(" gitlab.example.com ")).toBe("gitlab.example.com")
    expect(normalizeHost("localhost:8080")).toBe("localhost:8080")
    expect(normalizeHost("not a host")).toBe("")
    expect(normalizeHost("")).toBe("")
  })
})

describe("the activity weeks", () => {
  const today = new Date(2026, 11, 14) // Monday

  it("ends with the week that holds today, Monday first, and leaves later days empty", () => {
    const weeks = buildActivityWeeks(
      { "2026-12-14": 4 },
      { "2026-12-14": 2, "2026-12-10": 1 },
      today
    )
    const last = weeks[weeks.length - 1]!

    expect(weeks).toHaveLength(53)
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(last[0]).toEqual({ day: "2026-12-14", github: 4, gitlab: 2, total: 6 })
    expect(last.slice(1).every((day) => day === null)).toBe(true)
    expect(weeks[weeks.length - 2]![3]).toMatchObject({ day: "2026-12-10", gitlab: 1, total: 1 })
  })

  it("sums both sources over the days it shows", () => {
    const weeks = buildActivityWeeks(
      { "2026-12-14": 4, "2020-01-01": 99 },
      { "2026-12-10": 1 },
      today
    )

    expect(sumCounts(weeks)).toEqual({ github: 4, gitlab: 1 })
  })

  it("tells busy days apart all the way up, not just into four bands", () => {
    const counts: Record<string, number> = {}
    const base = new Date(2026, 11, 14)

    // Thirty days from 1 to 30, then a few huge ones.
    for (let day = 0; day < 30; day += 1) {
      const date = new Date(base)
      date.setDate(base.getDate() - day)
      counts[date.toISOString().slice(0, 10)] = day + 1
    }

    counts["2026-11-01"] = 400
    const weeks = buildActivityWeeks(counts, {}, base)
    const intensity = intensityScale(weeks)

    expect(intensity(1)).toBeLessThan(intensity(10))
    expect(intensity(10)).toBeLessThan(intensity(25))
    expect(intensity(25)).toBeLessThan(intensity(30))
    expect(intensity(30)).toBeLessThan(intensity(400))
    expect(intensity(400)).toBeLessThanOrEqual(1)
    expect(intensity(1)).toBeGreaterThanOrEqual(0)
  })

  it("draws a lone busy day at full strength", () => {
    const weeks = buildActivityWeeks({ "2026-12-14": 3 }, {}, new Date(2026, 11, 14))

    expect(intensityScale(weeks)(3)).toBe(1)
  })
})

const reply = (
  body: unknown,
  init: { status?: number; type?: string; headers?: Record<string, string> } = {}
) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": init.type ?? "application/json", ...init.headers }
  })

describe("fetching", () => {
  beforeEach(() => {
    clearMarketCache()
    localStorage.clear()
  })

  it("reads a GitHub graph and refuses a name that is not a username", async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(reply(githubHtml, { type: "text/html" }))
    ) as unknown as typeof fetch

    const fetched = await fetchGithubActivity("ItsEmilyJpg", fetchImpl, 1_000)
    expect(fetched.data["2026-12-13"]).toBe(12)

    await expect(fetchGithubActivity("no spaces", fetchImpl)).rejects.toThrow()
  })

  it("says to sign in when GitLab answers with its sign-in page, and does not hide it behind the cache", async () => {
    const ok = vi.fn(() => Promise.resolve(reply({ "2026-12-14": 3 }))) as unknown as typeof fetch
    await fetchGitlabActivity("gitlab.example.com", "me", ok, 1_000)

    const html = vi.fn(() =>
      Promise.resolve(reply("<html>sign in</html>", { type: "text/html" }))
    ) as unknown as typeof fetch

    await expect(
      fetchGitlabActivity("gitlab.example.com", "me", html, 1_000 + 3_600_000)
    ).rejects.toBeInstanceOf(SignInRequired)
  })

  it("counts the pending to-dos by reason, as the GitLab home page does", async () => {
    const seen: string[] = []
    const totals: Record<string, string> = {
      review_requested: "2",
      assigned: "1",
      build_failed: "0",
      unmergeable: "1",
      review_submitted: "3"
    }

    const fetchImpl = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input))
      seen.push(url.pathname)
      const action = url.searchParams.get("action")

      expect(url.searchParams.get("state")).toBe("pending")

      return Promise.resolve(
        reply([], { headers: { "x-total": action ? (totals[action] ?? "0") : "9" } })
      )
    }) as unknown as typeof fetch

    const { data } = await fetchGitlabAttention("gitlab.example.com", fetchImpl, 1_000)

    expect(data).toEqual({
      reviewRequested: 2,
      assigned: 1,
      buildFailed: 0,
      unmergeable: 1,
      reviewSubmitted: 3,
      all: 9
    })
    expect(new Set(seen)).toEqual(new Set(["/api/v4/todos"]))
  })

  it("treats a 401 as a sign-in, not an outage", async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(reply({ message: "401 Unauthorized" }, { status: 401 }))
    ) as unknown as typeof fetch

    await expect(fetchGitlabAttention("gitlab.example.com", fetchImpl)).rejects.toBeInstanceOf(
      SignInRequired
    )
  })
})

describe("the average of active days", () => {
  const weeks = buildActivityWeeks(
    { "2026-12-14": 10, "2026-12-13": 30, "2026-12-10": 20, "2026-12-09": 0 },
    { "2026-12-13": 10 },
    new Date(2026, 11, 14)
  )

  it("leaves days with nothing out of it, so quiet days don't pull it down", () => {
    const stats = activityStats(weeks)

    expect(stats.activeDays).toBe(3)
    expect(stats.total).toBe(70)
    expect(stats.average).toBeCloseTo(70 / 3)
    expect(stats.best).toMatchObject({ day: "2026-12-13", total: 40 })
  })

  it("has no average, and no best day, for a year with nothing in it", () => {
    expect(activityStats(buildActivityWeeks({}, {}, new Date(2026, 11, 14)))).toEqual({
      activeDays: 0,
      total: 0,
      average: 0,
      best: null
    })
  })

  it("compares a day with the average, calling anything within five percent even", () => {
    expect(versusAverage(30, 20)).toEqual({ kind: "above", percent: 50 })
    expect(versusAverage(10, 20)).toEqual({ kind: "below", percent: 50 })
    expect(versusAverage(20.5, 20)).toEqual({ kind: "even", percent: 0 })
    expect(versusAverage(0, 20)).toEqual({ kind: "none", percent: 0 })
    expect(versusAverage(5, 0)).toEqual({ kind: "none", percent: 0 })
  })
})
