import { describe, expect, it } from "vitest"

import {
  createDateEntry,
  dateRows,
  localTargetAt,
  MAX_DATE_NAME_LENGTH,
  MAX_DATES,
  normalizeDates,
  type DateEntry
} from "./dates"

// The suite runs in Chicago, so local components are the board's own wall clock.
const NOW = new Date(2026, 11, 23, 12, 16)

const entry = (name: string, target: Date, extra: Partial<DateEntry> = {}): DateEntry => ({
  id: name,
  name,
  targetAt: target.toISOString(),
  ...extra
})

const row = (target: Date, now = NOW) => dateRows({ dates: [entry("Dentist", target)] }, now)[0]!

describe("createDateEntry", () => {
  it("starts unnamed at the start of tomorrow, in this device's zone", () => {
    expect(createDateEntry(NOW)).toMatchObject({
      name: "",
      targetAt: new Date(2026, 11, 24).toISOString(),
      timeZone: "America/Chicago"
    })
  })
})

describe("normalizeDates", () => {
  it("drops what isn't a date and keeps the fields a row carries besides", () => {
    const newer = { ...entry("Dentist", NOW, { timeZone: "Europe/Prague" }), place: "Praha 2" }

    expect(normalizeDates([newer, "x", null, { id: "a", name: "No target" }])).toEqual([newer])
    expect(normalizeDates("not a list")).toEqual([])
  })

  it("holds rows to what the card shows, and drops a zone that isn't text", () => {
    const rows = Array.from({ length: MAX_DATES + 2 }, (_, index) => ({
      ...entry(` ${"n".repeat(MAX_DATE_NAME_LENGTH + 5)}`, NOW),
      id: String(index),
      timeZone: 5
    }))
    const kept = normalizeDates(rows)

    expect(kept).toHaveLength(MAX_DATES)
    expect(kept[0]!.name).toHaveLength(MAX_DATE_NAME_LENGTH)
    expect(kept[0]).not.toHaveProperty("timeZone")
  })
})

describe("dateRows", () => {
  it("puts what comes next first and what has been last", () => {
    const rows = dateRows(
      {
        dates: [
          entry("last week", new Date(2026, 11, 16, 9)),
          entry("spring", new Date(2027, 2, 25, 20, 15)),
          entry("yesterday", new Date(2026, 11, 22, 9)),
          entry("tomorrow", new Date(2026, 11, 24, 9))
        ]
      },
      NOW
    )

    expect(rows.map(({ name, isPast }) => [name, isPast])).toEqual([
      ["tomorrow", false],
      ["spring", false],
      ["yesterday", true],
      ["last week", true]
    ])
  })

  it("counts other days in midnights, whatever the hour", () => {
    // Fourteen days and twenty hours by the clock, which is the 15th day on a calendar.
    expect(row(new Date(2027, 0, 7, 8, 30)).left).toBe("15 days")
    expect(row(new Date(2026, 11, 24, 8)).left).toBe("Tomorrow")
    expect(row(new Date(2026, 11, 22, 23)).left).toBe("Yesterday")
    expect(row(new Date(2026, 11, 21, 8)).left).toBe("2 days ago")
  })

  it("counts today in hours and minutes", () => {
    expect(row(new Date(2026, 11, 23, 15, 30)).left).toBe("3 hours")
    expect(row(new Date(2026, 11, 23, 12, 36)).left).toBe("20 minutes")
    expect(row(NOW)).toMatchObject({ left: "Now", isPast: false })
    expect(row(new Date(2026, 11, 23, 10))).toMatchObject({ left: "2 hours ago", isPast: true })
  })

  it("reads a target at midnight as the whole day", () => {
    expect(row(new Date(2026, 11, 23))).toMatchObject({ left: "Today", isPast: false })
    expect(row(new Date(2026, 11, 24))).toMatchObject({ left: "Tomorrow", when: "Thu, Dec 24" })
    expect(row(new Date(2027, 0, 7)).when).toBe("Jan 7")
  })

  it("says only as much of the date as the count leaves out", () => {
    const when = (target: Date) => row(target).when.replace(/\s/g, " ")

    expect(when(new Date(2026, 11, 24, 9))).toBe("Thu 9:00 AM")
    expect(when(new Date(2027, 0, 7, 14, 30))).toBe("Jan 7, 2:30 PM")
    expect(when(new Date(2026, 11, 21, 8))).toBe("Dec 21")
    expect(when(new Date(2028, 2, 30, 12))).toBe("Mar 30, 2028")
    expect(row(new Date(2028, 2, 30, 12)).left).toBe("1 year")
    // The tooltip has all of it.
    expect(row(new Date(2027, 0, 7, 14, 30)).fullWhen).toMatch(/Thu, Jan 7, 2027/)
  })

  it("keeps a date set in another zone on its own day", () => {
    const prague = entry("Dentist", new Date("2027-01-06T23:00:00.000Z"), {
      timeZone: "Europe/Prague"
    })

    expect(dateRows({ dates: [prague] }, NOW)[0]).toMatchObject({ when: "Jan 7", left: "15 days" })
    expect(localTargetAt(prague)).toBe(new Date(2027, 0, 7).toISOString())
  })

  it("says so when a target can't be read, and puts it last", () => {
    const rows = dateRows(
      {
        dates: [{ id: "bad", name: "Bad", targetAt: "soon" }, entry("past", new Date(2020, 0, 1))]
      },
      NOW
    )

    expect(rows.at(-1)).toMatchObject({ name: "Bad", left: "Invalid date", when: "" })
  })

  it("leaves out what has passed when the card hides it, and nothing that hasn't", () => {
    const rows = dateRows(
      {
        hidePast: true,
        dates: [
          entry("yesterday", new Date(2026, 11, 22)),
          entry("an hour ago", new Date(2026, 11, 23, 11, 16)),
          // Starting this very minute reads "Now", and a date with no time lasts until midnight.
          entry("now", NOW),
          entry("today", new Date(2026, 11, 23)),
          entry("tomorrow", new Date(2026, 11, 24, 9)),
          { id: "bad", name: "bad", targetAt: "soon" }
        ]
      },
      NOW
    )

    expect(rows.map(({ name }) => name)).toEqual(["today", "now", "tomorrow", "bad"])
  })
})
