import type { CSSProperties } from "react"

import { intensityScale, type ActivityDay } from "~/lib/sources"

const CELL = 12
const GAP = 3
const PITCH = CELL + GAP
const LEFT = 22
const TOP = 16

const WEEKDAY_LABELS: [number, string][] = [
  [0, "M"],
  [2, "W"],
  [4, "F"]
]

// The accent runs from a faint wash to full strength across the lower three quarters of the scale, then keeps going toward the text color for the busiest days: brighter on a dark card, darker on a light one.
// That is what keeps the top of the range from being one flat shade.
const cellStyle = (t: number): CSSProperties => {
  const body = Math.min(t, 0.7) / 0.7
  const top = t > 0.7 ? (t - 0.7) / 0.3 : 0

  return {
    fill: `color-mix(in srgb, var(--card-accent-resolved), var(--text) ${Math.round(top * 55)}%)`,
    fillOpacity: Number((0.2 + body * 0.8).toFixed(3))
  }
}

const monthOf = (day: string) => Number(day.slice(5, 7)) - 1

const dayLabel = (day: ActivityDay): string => {
  const date = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(new Date(`${day.day}T12:00:00`))

  if (day.total === 0) {
    return `No contributions · ${date}`
  }

  const parts = [
    day.github > 0 ? `${day.github} GitHub` : "",
    day.gitlab > 0 ? `${day.gitlab} GitLab` : ""
  ]
    .filter(Boolean)
    .join(", ")

  return `${day.total} contribution${day.total === 1 ? "" : "s"} (${parts}) · ${date}`
}

// A year of days as a grid of squares, a column to a week, shaded by how much happened: the accent of the card at four strengths over a faint empty square.
// It is drawn as one SVG that scales to the card's width, and a day says what it holds in its tooltip.
export const Heatmap = ({
  weeks,
  selected,
  onHover,
  onPin
}: {
  weeks: (ActivityDay | null)[][]
  /** The day whose numbers are on show below, outlined on the map. */
  selected?: string | null
  onHover?: (day: string | null) => void
  onPin?: (day: string) => void
}) => {
  const intensity = intensityScale(weeks)
  const width = LEFT + weeks.length * PITCH
  const height = TOP + 7 * PITCH

  let lastLabelled = -3
  let lastMonth = -1

  const monthLabels = weeks.flatMap((week, column) => {
    const first = week.find((day) => day !== null)

    if (!first) {
      return []
    }

    const month = monthOf(first.day)
    const changed = month !== lastMonth
    lastMonth = month

    if (!changed || column - lastLabelled < 3) {
      return []
    }

    lastLabelled = column
    return [
      {
        column,
        text: new Intl.DateTimeFormat(undefined, { month: "short" }).format(
          new Date(`${first.day}T12:00:00`)
        )
      }
    ]
  })

  return (
    <div className="heatmap-scroll">
      <svg
        aria-label="Contributions over the last year"
        className="heatmap"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        {monthLabels.map(({ column, text }) => (
          <text
            className="heatmap__label"
            key={`${column}-${text}`}
            x={LEFT + column * PITCH}
            y={10}
          >
            {text}
          </text>
        ))}
        {WEEKDAY_LABELS.map(([row, text]) => (
          <text className="heatmap__label" key={text} x={0} y={TOP + row * PITCH + CELL - 2}>
            {text}
          </text>
        ))}
        {weeks.map((week, column) =>
          week.map((day, row) =>
            day ? (
              <rect
                className={`heatmap__cell${day.total > 0 ? " heatmap__cell--active" : ""}${day.day === selected ? " heatmap__cell--selected" : ""}`}
                height={CELL}
                onClick={() => onPin?.(day.day)}
                onPointerEnter={() => onHover?.(day.day)}
                onPointerLeave={() => onHover?.(null)}
                key={day.day}
                rx={2.5}
                style={day.total > 0 ? cellStyle(intensity(day.total)) : undefined}
                width={CELL}
                x={LEFT + column * PITCH}
                y={TOP + row * PITCH}
              >
                <title>{dayLabel(day)}</title>
              </rect>
            ) : null
          )
        )}
      </svg>
    </div>
  )
}
