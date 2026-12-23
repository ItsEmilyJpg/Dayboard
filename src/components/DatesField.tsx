import { useEffect, useRef, useState } from "react"

import {
  createDateEntry,
  localTargetAt,
  MAX_DATE_NAME_LENGTH,
  MAX_DATES,
  type DateEntry
} from "~/lib/dates"
import {
  dateTimeInputValueToIsoInstant,
  getSystemTimeZone,
  isoInstantToDateTimeInputValue
} from "~/lib/time"

const DateEntryRow = ({
  entry,
  label,
  latest,
  onChange,
  onRemove
}: {
  entry: DateEntry
  label: string
  latest: string
  onChange: (entry: DateEntry) => void
  onRemove: () => void
}) => {
  // The raw string, so a cleared or half-typed date is shown as it is instead of snapping back to the stored one.
  const [whenInput, setWhenInput] = useState<string | null>(null)

  const updateWhen = (value: string) => {
    setWhenInput(value)
    const targetAt = dateTimeInputValueToIsoInstant(value)

    // A half-entered date still hands up a new entry: the dialog has been touched, so clicking away asks for the rest rather than closing on it.
    onChange(targetAt ? { ...entry, targetAt, timeZone: getSystemTimeZone() } : { ...entry })
  }

  return (
    <div aria-label={label} className="dates-field__row" role="group">
      <input
        aria-label="What"
        className="dates-field__name"
        dir="auto"
        maxLength={MAX_DATE_NAME_LENGTH}
        onChange={(event) => onChange({ ...entry, name: event.currentTarget.value })}
        // A name of nothing but spaces would leave a row that says only how far off it is.
        pattern=".*\S.*"
        placeholder="Dentist, checkup…"
        required
        title="Give it a name."
        type="text"
        value={entry.name}
      />
      <input
        aria-label="When"
        className="dates-field__when"
        max={latest}
        onChange={(event) => updateWhen(event.currentTarget.value)}
        required
        type="datetime-local"
        value={whenInput ?? isoInstantToDateTimeInputValue(localTargetAt(entry))}
      />
      <button
        aria-label={`Remove ${entry.name.trim() || label.toLowerCase()}`}
        className="dates-field__remove"
        onClick={onRemove}
        title="Remove"
        type="button"
      >
        <svg aria-hidden="true" fill="none" height="15" viewBox="0 0 24 24" width="15">
          <path
            d="M6 6l12 12M18 6 6 18"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="2"
          />
        </svg>
      </button>
    </div>
  )
}

// The dates card's list, edited in the dialog rather than on the card: each row needs a date picker, which a card has no room for.
export const DatesField = ({
  value,
  latest,
  onChange
}: {
  value: DateEntry[]
  /** The latest date a field takes, shared with the dialog's other date fields. */
  latest: string
  onChange: (value: DateEntry[]) => void
}) => {
  const fieldRef = useRef<HTMLDivElement>(null)
  // Where to send focus once the list has changed: adding and removing both take away the button that was pressed, or leave it behind the row it made.
  const landing = useRef<{ row: number; on: string } | null>(null)

  useEffect(() => {
    const spot = landing.current

    if (!spot) {
      return
    }

    landing.current = null
    const rows = fieldRef.current?.querySelectorAll(".dates-field__row") ?? []
    const target =
      rows[Math.min(spot.row, rows.length - 1)]?.querySelector<HTMLElement>(spot.on) ??
      fieldRef.current?.querySelector<HTMLElement>(".dates-field__add")
    target?.focus()
  }, [value])

  return (
    <div className="form-label-group dates-field" ref={fieldRef}>
      <span>Dates</span>
      {value.map((entry, index) => (
        <DateEntryRow
          entry={entry}
          key={entry.id}
          label={`Date ${index + 1}`}
          latest={latest}
          onChange={(next) => onChange(value.map((other) => (other.id === next.id ? next : other)))}
          onRemove={() => {
            landing.current = { row: index, on: ".dates-field__remove" }
            onChange(value.filter((other) => other.id !== entry.id))
          }}
        />
      ))}
      {/* A full card has nowhere to put another, so the button goes, like a full todo list's field. */}
      {value.length < MAX_DATES ? (
        <button
          className="secondary-button dates-field__add"
          onClick={() => {
            landing.current = { row: value.length, on: ".dates-field__name" }
            onChange([...value, createDateEntry()])
          }}
          type="button"
        >
          Add another
        </button>
      ) : null}
    </div>
  )
}
