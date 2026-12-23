// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { DatesField } from "./DatesField"
import { MAX_DATES, type DateEntry } from "~/lib/dates"

const entry = (name: string): DateEntry => ({
  id: name,
  name,
  targetAt: new Date(2027, 0, 7, 14, 30).toISOString()
})

const renderField = (initial: DateEntry[]) => {
  const onChange = vi.fn()
  const Harness = () => {
    const [value, setValue] = useState(initial)

    return (
      <DatesField
        latest="9999-12-31T23:59"
        onChange={(next) => {
          onChange(next)
          setValue(next)
        }}
        value={value}
      />
    )
  }

  render(<Harness />)

  return onChange
}

const rowField = (row: string, field: string) =>
  within(screen.getByRole("group", { name: row })).getByLabelText(field)

describe("DatesField", () => {
  it("edits one row's name and date, and records the zone the date was set in", () => {
    const onChange = renderField([entry("Dentist"), entry("Eyes")])

    fireEvent.change(rowField("Date 2", "What"), { target: { value: "Optician" } })
    fireEvent.change(rowField("Date 2", "When"), { target: { value: "2027-02-01T08:00" } })

    expect(onChange).toHaveBeenLastCalledWith([
      entry("Dentist"),
      {
        id: "Eyes",
        name: "Optician",
        targetAt: new Date(2027, 1, 1, 8).toISOString(),
        timeZone: "America/Chicago"
      }
    ])
  })

  it("leaves a cleared date on show and keeps the last whole one", () => {
    const onChange = renderField([entry("Dentist")])

    fireEvent.change(rowField("Date 1", "When"), { target: { value: "" } })

    expect(rowField("Date 1", "When")).toHaveValue("")
    expect(rowField("Date 1", "When")).toBeInvalid()
    expect(onChange).toHaveBeenLastCalledWith([entry("Dentist")])
  })

  it("holds a name of nothing but spaces", () => {
    renderField([entry("Dentist")])

    fireEvent.change(rowField("Date 1", "What"), { target: { value: "  " } })
    expect(rowField("Date 1", "What")).toBeInvalid()
  })

  it("adds rows until the card is full, landing in each new name", () => {
    renderField(Array.from({ length: MAX_DATES - 2 }, (_, index) => entry(`Visit ${index + 1}`)))

    for (const added of [MAX_DATES - 1, MAX_DATES]) {
      fireEvent.click(screen.getByRole("button", { name: "Add another" }))
      expect(rowField(`Date ${added}`, "What")).toHaveFocus()
    }

    expect(screen.queryByRole("button", { name: "Add another" })).not.toBeInTheDocument()
  })

  it("keeps the keyboard's place as rows are removed", () => {
    renderField([entry("One"), entry("Two")])

    fireEvent.click(screen.getByRole("button", { name: "Remove One" }))
    expect(screen.getByRole("button", { name: "Remove Two" })).toHaveFocus()
    fireEvent.click(screen.getByRole("button", { name: "Remove Two" }))
    expect(screen.getByRole("button", { name: "Add another" })).toHaveFocus()
  })
})
