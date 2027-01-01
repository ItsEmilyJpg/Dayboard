import {
  calendarDaysBetween,
  formatCountdownTarget,
  getCountdownParts,
  getFormatter,
  getSystemTimeZone,
  isDateCountdown,
  localizeCountdown
} from "./time"
import type { CountdownWidget, DatesWidget } from "./types"

// Helpers for the dates widget: a few named countdowns sharing one card, such as the next visit to each doctor.

export interface DateEntry {
  id: string
  name: string
  /** An instant, stored and read the way a countdown's own target is: at local midnight it is a date, with no time of day. */
  targetAt: string
  /** The IANA zone the date was set in, which keeps it the same day on a device somewhere else (see `localizeCountdown` in time.ts). */
  timeZone?: string | undefined
}

// Four rows are what a card of the usual size shows whole under a title that wraps; a list past that takes a card two rows of the board tall.
export const STANDARD_CARD_DATES = 4
// And twelve are what the tall card shows whole under the same title, so nothing on it scrolls either.
export const MAX_DATES = 12
export const MAX_DATE_NAME_LENGTH = 120

// Starts where a new countdown does, at the start of tomorrow, so a picked day stays a date until a time is set.
export const createDateEntry = (now = new Date()): DateEntry => {
  const target = new Date(now)
  target.setDate(target.getDate() + 1)
  target.setHours(0, 0, 0, 0)

  return {
    id: crypto.randomUUID(),
    name: "",
    targetAt: target.toISOString(),
    timeZone: getSystemTimeZone()
  }
}

// Accept whatever a stored or imported board carries: drop rows that aren't dates and hold the rest to what the card can show.
// Anything else a row carries is left on it for the version that wrote it.
export const normalizeDates = (value: unknown): DateEntry[] =>
  (Array.isArray(value) ? value : [])
    .filter(
      (entry): entry is DateEntry =>
        typeof entry?.id === "string" &&
        typeof entry?.name === "string" &&
        typeof entry?.targetAt === "string"
    )
    .slice(0, MAX_DATES)
    .map(({ timeZone, ...entry }) => ({
      ...entry,
      name: entry.name.trim().slice(0, MAX_DATE_NAME_LENGTH),
      ...(typeof timeZone === "string" && timeZone ? { timeZone } : {})
    }))

// A row as the countdown it is, on this device's calendar, so both cards read a date by the same rules.
const toCountdown = (entry: DateEntry): CountdownWidget =>
  localizeCountdown({
    id: entry.id,
    kind: "countdown",
    title: entry.name,
    colorPreset: "slate",
    settings: { targetAt: entry.targetAt, timeZone: entry.timeZone }
  })

/** The row's target as this device's calendar has it, which is what the dialog's field shows. */
export const localTargetAt = (entry: DateEntry): string => toCountdown(entry).settings.targetAt

export interface DateRow {
  id: string
  name: string
  /** The day or the time, whichever the count doesn't already say, short enough to share a line with the name. */
  when: string
  /** The same in full, for the tooltip. */
  fullWhen: string
  /** How far off it is, in the one unit that matters: "Tomorrow", "12 days", "3 hours ago". */
  left: string
  isPast: boolean
}

// A row has room for one unit rather than a countdown's two, and the date beside it already gives the rest.
// So a day other than today is counted in midnights, the way people count to an appointment: one at 9:00 the morning after next is 2 days off however late it is now.
const describeLeft = (countdown: CountdownWidget, now: Date): string => {
  const days = calendarDaysBetween(now, new Date(countdown.settings.targetAt))

  if (days === 1) {
    return "Tomorrow"
  }

  if (days === -1) {
    return "Yesterday"
  }

  const { label, status } = getCountdownParts(countdown, now)

  if (status === "today") {
    return "Today"
  }

  if (status === "due") {
    return "Now"
  }

  const [largest = label] = label.replace(/ (from now|ago)$/, "").split(", ")
  const left = days !== 0 && !largest.includes("year") ? `${Math.abs(days)} days` : largest

  return status === "past" ? `${left} ago` : left
}

// The date shares its line with the name, and every letter it takes is one the name loses, so it says only what the count beside it doesn't.
// This week that is the weekday and the time; later on, the day and the time; and once it has been, or is a year or more off, just the day.
const describeWhen = (
  target: Date,
  {
    days,
    isDate,
    isPast,
    isYears
  }: { days: number; isDate: boolean; isPast: boolean; isYears: boolean }
): string => {
  const isThisWeek = !isPast && days < 7
  const withTime = !isDate && !isPast && !isYears

  return getFormatter({
    ...(isThisWeek ? { weekday: "short" } : {}),
    ...(isThisWeek && withTime ? {} : { month: "short", day: "numeric" }),
    ...(isYears ? { year: "numeric" } : {}),
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {})
  }).format(target)
}

// The card's rows in the order they matter: what is coming, soonest first, then what has been, latest first.
// The stored list keeps the order it was written in; only the card sorts, and only the card leaves out what has passed when it is asked to.
export const dateRows = (
  { dates, hidePast = false }: DatesWidget["settings"],
  now: Date
): DateRow[] => {
  const rows = dates.map((entry) => {
    const countdown = toCountdown(entry)
    const target = new Date(countdown.settings.targetAt)
    const time = target.getTime()

    if (Number.isNaN(time)) {
      return {
        time: Number.NEGATIVE_INFINITY,
        row: {
          id: entry.id,
          name: entry.name,
          when: "",
          fullWhen: "",
          left: "Invalid date",
          isPast: true
        }
      }
    }

    const isDate = isDateCountdown(countdown)
    const days = calendarDaysBetween(now, target)
    const left = describeLeft(countdown, now)
    // A date lasts the whole of its day.
    const isPast = isDate ? days < 0 : now.getTime() - time >= 60_000

    return {
      time,
      row: {
        id: entry.id,
        name: entry.name,
        when: describeWhen(target, { days, isDate, isPast, isYears: left.includes("year") }),
        fullWhen: formatCountdownTarget(countdown, now),
        left,
        isPast
      }
    }
  })

  return (
    rows
      // A target that can't be read hasn't happened, and hidden it would never be put right.
      .filter(({ row, time }) => !(hidePast && row.isPast && Number.isFinite(time)))
      .sort((a, b) =>
        a.row.isPast !== b.row.isPast
          ? Number(a.row.isPast) - Number(b.row.isPast)
          : a.row.isPast
            ? b.time - a.time
            : a.time - b.time
      )
      .map(({ row }) => row)
  )
}
