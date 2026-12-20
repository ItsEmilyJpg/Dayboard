// @vitest-environment jsdom

import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { QuoteRatingsDialog } from "./QuoteRatingsDialog"
import { quoteKey } from "~/lib/quotes"
import type { QuoteWidget } from "~/lib/types"

const quote = (ratings?: QuoteWidget["settings"]["ratings"]): QuoteWidget => ({
  id: "q",
  kind: "quote",
  title: "Reminder",
  colorPreset: "violet",
  settings: {
    quotes: ["Fits.", "Mixed.", "Unrated."],
    rotation: "daily",
    ...(ratings ? { ratings } : {})
  }
})

describe("QuoteRatingsDialog", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 15), toFake: ["Date"] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("renders nothing without an open card", () => {
    const { container } = render(
      <QuoteRatingsDialog isOpen={false} item={quote()} onClose={() => {}} />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("says where ratings will gather before there are any", () => {
    render(<QuoteRatingsDialog isOpen item={quote()} onClose={() => {}} />)

    expect(screen.getByRole("heading", { name: "Quote ratings" })).toBeInTheDocument()
    expect(screen.getByText(/how each day landed will gather here/)).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Week by week" })).not.toBeInTheDocument()
  })

  it("totals the last twelve weeks, week by week and quote by quote", () => {
    const onClose = vi.fn()

    render(
      <QuoteRatingsDialog
        isOpen
        item={quote([
          ["2026-12-08", -1, quoteKey("Mixed.")],
          ["2026-12-14", 1, quoteKey("Fits.")],
          ["2026-12-15", 0, quoteKey("Mixed.")],
          ["2026-12-20", 1, quoteKey("Fits.")]
        ])}
        onClose={onClose}
      />
    )

    expect(screen.getByText(/4 days rated in the last 12 weeks/)).toBeInTheDocument()

    const totals = within(screen.getByRole("list", { name: "Totals" }))
    expect(totals.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "2Fits today",
      "1So-so",
      "1Not today"
    ])

    const weeks = within(screen.getByRole("list", { name: "Week by week" })).getAllByRole(
      "listitem"
    )
    expect(weeks).toHaveLength(12)
    expect(weeks.at(-1)).toHaveAccessibleName(/2 fits today, 1 so-so, 0 not today$/)
    expect(weeks.at(-2)).toHaveAccessibleName(/0 fits today, 0 so-so, 1 not today$/)
    expect(weeks.at(-3)).toHaveAccessibleName(/not rated$/)

    // Best received first, and a quote nobody rated isn't listed.
    const rows = screen.getAllByText(/^(Fits|Mixed|Unrated)\.$/)
    expect(rows.map((row) => row.textContent)).toEqual(["Fits.", "Mixed."])

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(onClose).toHaveBeenCalled()
  })

  it("moves on to the new week when left open over Sunday midnight", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 23, 59) })

    render(
      <QuoteRatingsDialog
        isOpen
        item={quote([["2026-12-20", 1, quoteKey("Fits.")]])}
        onClose={() => {}}
      />
    )

    const lastWeek = () =>
      within(screen.getByRole("list", { name: "Week by week" }))
        .getAllByRole("listitem")
        .at(-1)
    expect(lastWeek()).toHaveAccessibleName(/1 fits today/)

    act(() => {
      vi.advanceTimersByTime(2 * 60_000)
    })

    expect(lastWeek()).toHaveAccessibleName(/^Dec 21\W+27: not rated$/)
  })
})
