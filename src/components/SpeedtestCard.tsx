import { useEffect, useRef, useState, type ForwardedRef } from "react"

import { CardShell } from "~/components/CardShell"
import type { ShellProps } from "~/components/SourceCards"
import { Sparkline } from "~/components/Sparkline"
import type { SeriesPoint } from "~/lib/market"
import {
  formatLatency,
  formatMeasuredAt,
  formatSpeed,
  NO_READING,
  readLastResult,
  runSpeedtest,
  watchLastResult,
  writeLastResult,
  type SpeedtestNumbers,
  type SpeedtestReading,
  type SpeedtestResult
} from "~/lib/speedtest"
import type { SpeedtestWidget } from "~/lib/types"

const NOTHING_YET = "–"

const shown = (value: number | null | undefined, format: (value: number) => string): string =>
  typeof value === "number" ? format(value) : NOTHING_YET

// One direction on one line: what it is, how fast, and how steadily it held.
const SpeedRow = ({
  label,
  value,
  curve,
  top
}: {
  label: string
  value: number | null | undefined
  curve: SeriesPoint[]
  /** The fastest either direction went, which both charts are drawn against so their heights compare. */
  top: number
}) => (
  <div className="speedtest-row">
    <span className="speedtest-row__label">{label}</span>
    <span
      className={`speedtest-row__value${typeof value === "number" ? "" : " speedtest-row__value--empty"}`}
    >
      {shown(value, formatSpeed)} <span className="speedtest-row__unit">Mbps</span>
    </span>
    <span className="speedtest-row__chart">
      <Sparkline
        frame={{ start: 0, end: 1, low: 0, high: top }}
        label={`${label} speed during the test`}
        points={curve}
      />
    </span>
  </div>
)

// The server and when it was measured share the detail line, and while a test runs, what it is measuring takes the time's place.
export const SpeedtestCard = ({
  item,
  shell,
  cardRef
}: {
  item: SpeedtestWidget
  shell: ShellProps
  cardRef: ForwardedRef<HTMLElement>
}) => {
  const { host } = item.settings
  const [last, setLast] = useState(() => readLastResult(host))
  const [reading, setReading] = useState<SpeedtestReading | null>(null)
  const [error, setError] = useState("")
  // The result of this card's own run, which it reads out; one measured by another card is only shown.
  const [finished, setFinished] = useState<SpeedtestResult | null>(null)
  const running = useRef<AbortController | null>(null)

  useEffect(() => watchLastResult(host, setLast), [host])

  // A card that leaves the board (archived, deleted, or hidden with the rest) takes its test with it.
  useEffect(() => () => running.current?.abort(), [])

  const start = async () => {
    const controller = new AbortController()
    running.current = controller
    setError("")
    setFinished(null)
    setReading(NO_READING)

    try {
      const result = await runSpeedtest(host, { signal: controller.signal, onReading: setReading })
      writeLastResult(host, result)
      setFinished(result)
    } catch (problem) {
      if (!controller.signal.aborted) {
        setError(problem instanceof Error ? problem.message : "The test was cut short. Try again.")
      }
    } finally {
      setReading(null)
    }
  }

  const numbers: SpeedtestNumbers | null = reading ?? last
  const top = Math.max(
    1,
    ...[...(numbers?.downloadCurve ?? []), ...(numbers?.uploadCurve ?? [])].map(
      (point) => point.value
    )
  )

  const detail = [
    host,
    reading ? `measuring ${reading.phase}` : last ? formatMeasuredAt(last.at) : ""
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <CardShell {...shell} bodyClassName="board-row__body--speedtest" detail={detail} ref={cardRef}>
      <SpeedRow
        curve={numbers?.downloadCurve ?? []}
        label="Download"
        top={top}
        value={numbers?.download}
      />
      <SpeedRow
        curve={numbers?.uploadCurve ?? []}
        label="Upload"
        top={top}
        value={numbers?.upload}
      />
      <div className="speedtest-footer">
        {error ? (
          <p className="board-row__meta" role="alert">
            {error}
          </p>
        ) : (
          <p className="board-row__meta">
            <span>Ping {shown(numbers?.ping, formatLatency)} ms</span>
            <span>Jitter {shown(numbers?.jitter, formatLatency)} ms</span>
          </p>
        )}
        {reading ? (
          <button className="timer-button" onClick={() => running.current?.abort()} type="button">
            Stop
          </button>
        ) : (
          <button
            className="timer-button timer-button--primary"
            onClick={() => void start()}
            type="button"
          >
            {last ? "Test again" : "Start"}
          </button>
        )}
      </div>
      {/* The numbers change several times a second, so only what is being measured, and then the result, is read out. */}
      <span className="sr-only" role="status">
        {reading
          ? `Measuring ${reading.phase}`
          : finished
            ? `Download ${formatSpeed(finished.download)} Mbps, upload ${formatSpeed(finished.upload)} Mbps`
            : ""}
      </span>
    </CardShell>
  )
}
