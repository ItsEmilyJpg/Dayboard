import type { SeriesPoint } from "~/lib/market"

const WIDTH = 200
const HEIGHT = 56
const PAD = 3

// A flat line chart drawn as one SVG path, with no chart library and no gradient: the line takes the card's accent and a faint solid wash sits under it.
// The box is stretched to the card's width, so strokes are kept a constant width on screen.
// It is fitted to its own points unless given a `frame`, the stretch and the values to draw against, for a line that is still growing or that is compared with another.
export const Sparkline = ({
  points,
  label,
  frame
}: {
  points: SeriesPoint[]
  label: string
  frame?: { start: number; end: number; low: number; high: number } | undefined
}) => {
  if (points.length < 2) {
    return null
  }

  const values = points.map((point) => point.value)
  const low = frame?.low ?? Math.min(...values)
  const high = frame?.high ?? Math.max(...values)
  const start = frame?.start ?? points[0]!.t
  const span = (frame?.end ?? points[points.length - 1]!.t) - start || 1
  const range = high - low || 1

  const xOf = (point: SeriesPoint) => (((point.t - start) / span) * WIDTH).toFixed(1)
  const coords = points.map((point) => {
    const y = HEIGHT - PAD - ((point.value - low) / range) * (HEIGHT - PAD * 2)

    return `${xOf(point)},${y.toFixed(1)}`
  })

  const line = `M${coords.join("L")}`
  const from = xOf(points[0]!)
  const to = xOf(points[points.length - 1]!)

  return (
    <svg
      aria-label={label}
      className="sparkline"
      preserveAspectRatio="none"
      role="img"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path className="sparkline__area" d={`${line}L${to},${HEIGHT}L${from},${HEIGHT}Z`} />
      <path className="sparkline__line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
