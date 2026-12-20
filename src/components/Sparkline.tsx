import type { SeriesPoint } from "~/lib/market"

const WIDTH = 200
const HEIGHT = 56
const PAD = 3

// A flat line chart drawn as one SVG path, with no chart library and no gradient: the line takes the card's accent and a faint solid wash sits under it.
// The box is stretched to the card's width, so strokes are kept a constant width on screen.
export const Sparkline = ({ points, label }: { points: SeriesPoint[]; label: string }) => {
  if (points.length < 2) {
    return null
  }

  const values = points.map((point) => point.value)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const first = points[0]!.t
  const span = points[points.length - 1]!.t - first || 1
  const range = high - low || 1

  const coords = points.map((point) => {
    const x = ((point.t - first) / span) * WIDTH
    const y = HEIGHT - PAD - ((point.value - low) / range) * (HEIGHT - PAD * 2)

    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const line = `M${coords.join("L")}`

  return (
    <svg
      aria-label={label}
      className="sparkline"
      preserveAspectRatio="none"
      role="img"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path className="sparkline__area" d={`${line}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`} />
      <path className="sparkline__line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
