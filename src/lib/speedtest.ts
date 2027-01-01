import type { SeriesPoint } from "./market"
import { normalizeHost } from "./sources"

// The speed test is LibreSpeed's (https://github.com/librespeed/speedtest): its worker ships with the extension as released, in public/librespeed, and this file tells it which server to use and reads what it reports.
// It runs only when the card's button is pressed, because a fast connection moves a gigabyte or more in one run, and it talks to the card's server and nothing else: LibreSpeed's IP lookup and its telemetry are both left out.
// A LibreSpeed server answers any page that asks with `cors=true`, so no host permission is needed for one.

/** CESNET's public LibreSpeed server in Prague. */
export const DEFAULT_SPEEDTEST_HOST = "speedtest.cesnet.cz"

export const speedtestHost = (value: string): string =>
  normalizeHost(value) || DEFAULT_SPEEDTEST_HOST

export type SpeedtestPhase = "ping" | "download" | "upload"

export interface SpeedtestNumbers {
  /** Milliseconds: the quickest answer, and how much one answer's time differs from the next. */
  ping: number | null
  jitter: number | null
  /** Megabits a second. */
  download: number | null
  upload: number | null
  /** The speed so far as each half went on, with `t` running from 0 to 1 over that half. */
  downloadCurve: SeriesPoint[]
  uploadCurve: SeriesPoint[]
}

export interface SpeedtestReading extends SpeedtestNumbers {
  phase: SpeedtestPhase
}

export interface SpeedtestResult extends SpeedtestNumbers {
  ping: number
  jitter: number
  download: number
  upload: number
  /** When it finished, in epoch milliseconds. */
  at: number
}

// --- Running ----------------------------------------------------------------------------------

const POLL_MS = 200
// The worker never gives up on a request that hangs, so a run that reports nothing new for this long is over.
const STALL_MS = 10_000

const WORKER_URL = "/librespeed/speedtest_worker.js"

export const workerSettings = (host: string) => {
  const backend = `https://${host}/backend`

  return {
    // Ping and jitter, then download, then upload, with a second between them for the line to settle.
    test_order: "P_D_U",
    url_ping: `${backend}/empty.php?cors=true`,
    url_dl: `${backend}/garbage.php?cors=true`,
    url_ul: `${backend}/empty.php?cors=true`,
    count_ping: 20,
    // At most this many seconds each way; LibreSpeed stops a fast connection at about a third of it, which also keeps down what a run uses.
    time_dl_max: 10,
    time_ul_max: 10,
    // What got through, rather than an estimate with the protocols' own overhead added back, which is how CESNET's page counts too.
    overheadCompensationFactor: 1,
    // A stream that fails ends the run. Left to retry, the worker asks an unreachable server again without a pause.
    xhr_ignoreErrors: 0,
    telemetry_level: "disabled"
  }
}

const PHASES: Record<number, SpeedtestPhase> = { 1: "download", 2: "ping", 3: "upload" }
const FINISHED = 4

/** Where a run starts from. */
export const NO_READING: SpeedtestReading = {
  phase: "ping",
  ping: null,
  jitter: null,
  download: null,
  upload: null,
  downloadCurve: [],
  uploadCurve: []
}

// The worker reports numbers as text, empty until there is one and "Fail" when its part of the test failed.
const reported = (value: unknown): number | null => {
  const number = typeof value === "string" && value !== "" ? Number(value) : NaN

  return Number.isFinite(number) ? number : null
}

const extendCurve = (curve: SeriesPoint[], progress: unknown, value: number | null) => {
  const last = curve[curve.length - 1]
  const t = typeof progress === "number" ? Math.min(1, progress) : 0

  return value === null || t <= (last?.t ?? 0) ? curve : [...curve, { t, value }]
}

// One status report laid over what was known before it.
export const readStatus = (
  before: SpeedtestReading,
  status: Record<string, unknown>
): SpeedtestReading => {
  const download = reported(status["dlStatus"])
  const upload = reported(status["ulStatus"])

  return {
    phase: PHASES[Number(status["testState"])] ?? before.phase,
    ping: reported(status["pingStatus"]),
    jitter: reported(status["jitterStatus"]),
    download,
    upload,
    downloadCurve: extendCurve(before.downloadCurve, status["dlProgress"], download),
    uploadCurve: extendCurve(before.uploadCurve, status["ulProgress"], upload)
  }
}

const hasFailed = (status: Record<string, unknown>): boolean =>
  [status["pingStatus"], status["dlStatus"], status["ulStatus"]].includes("Fail")

// Runs one test and resolves with its result, calling `onReading` as the numbers come in.
// Aborting the signal, or any failure, ends the worker and every request it has open with it.
export const runSpeedtest = (
  host: string,
  {
    signal,
    onReading,
    createWorker = () => new Worker(WORKER_URL)
  }: {
    signal: AbortSignal
    onReading: (reading: SpeedtestReading) => void
    createWorker?: () => Worker
  }
): Promise<SpeedtestResult> =>
  new Promise((resolve, reject) => {
    const worker = createWorker()
    let reading = NO_READING
    let lastReport = ""
    let lastChange = Date.now()

    const end = () => {
      clearInterval(poll)
      signal.removeEventListener("abort", stop)
      worker.terminate()
    }

    const fail = () => {
      end()
      reject(
        new Error(
          reading.ping === null ? `Couldn’t reach ${host}.` : "The test was cut short. Try again."
        )
      )
    }

    const stop = () => {
      end()
      reject(new DOMException("Stopped", "AbortError"))
    }

    const poll = setInterval(() => {
      if (Date.now() - lastChange > STALL_MS) {
        fail()
      } else {
        worker.postMessage("status")
      }
    }, POLL_MS)

    worker.onerror = fail
    worker.onmessage = (event: MessageEvent<string>) => {
      if (event.data === lastReport) {
        return
      }

      lastReport = event.data
      lastChange = Date.now()

      const status = JSON.parse(event.data) as Record<string, unknown>

      if (hasFailed(status)) {
        fail()
        return
      }

      reading = readStatus(reading, status)

      if (status["testState"] !== FINISHED) {
        onReading(reading)
        return
      }

      const { phase: _, ping, jitter, download, upload, ...curves } = reading

      // Nothing measured either way is a server that answered without being a speed test.
      if (ping === null || jitter === null || !download || !upload) {
        fail()
        return
      }

      end()
      resolve({ ping, jitter, download, upload, ...curves, at: Date.now() })
    }

    if (signal.aborted) {
      stop()
      return
    }

    signal.addEventListener("abort", stop)
    worker.postMessage(`start ${JSON.stringify(workerSettings(host))}`)
  })

// --- The last result --------------------------------------------------------------------------

// The last result is kept in localStorage and not on the card, because it measures this device's connection: synced, a laptop at home would show what a desktop at work got.
// It is kept by server, so a new tab shows it at once and a copied card has the same one.
const RESULT_PREFIX = "dayboard-speedtest:"

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

const isCurve = (value: unknown): value is SeriesPoint[] =>
  Array.isArray(value) &&
  value.every(
    (point: Partial<SeriesPoint> | null) => isFiniteNumber(point?.t) && isFiniteNumber(point.value)
  )

export const readLastResult = (host: string): SpeedtestResult | null => {
  try {
    const stored = JSON.parse(
      localStorage.getItem(RESULT_PREFIX + host) ?? "null"
    ) as Partial<SpeedtestResult> | null

    return stored &&
      [stored.ping, stored.jitter, stored.download, stored.upload, stored.at].every(
        isFiniteNumber
      ) &&
      isCurve(stored.downloadCurve) &&
      isCurve(stored.uploadCurve)
      ? (stored as SpeedtestResult)
      : null
  } catch {
    return null
  }
}

type ResultListener = (result: SpeedtestResult | null) => void

const listeners = new Map<string, Set<ResultListener>>()

export const writeLastResult = (host: string, result: SpeedtestResult) => {
  try {
    localStorage.setItem(RESULT_PREFIX + host, JSON.stringify(result))
  } catch {
    // Without localStorage the cards on this page still show this result, and the next tab starts without one.
  }

  listeners.get(host)?.forEach((listener) => listener(result))
}

// Every card on a server shows its latest result, whichever of them, or of the board tabs open on this device, measured it.
// The storage event only reaches the tabs that did not make the change, so the page that did is told directly; a cleared localStorage reports no key at all.
export const watchLastResult = (host: string, listener: ResultListener): (() => void) => {
  const watching = listeners.get(host) ?? new Set()
  listeners.set(host, watching.add(listener))

  const handleStorage = (event: StorageEvent) => {
    if (event.key === RESULT_PREFIX + host || event.key === null) {
      listener(readLastResult(host))
    }
  }

  window.addEventListener("storage", handleStorage)

  return () => {
    watching.delete(listener)
    window.removeEventListener("storage", handleStorage)
  }
}

// --- Formatting -------------------------------------------------------------------------------

// One decimal while it says something, and none once the number is big enough to go without.
const format = (value: number, wholeFrom: number): string =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: value < wholeFrom ? 1 : 0 }).format(
    value
  )

export const formatSpeed = (mbps: number): string => format(mbps, 100)

export const formatLatency = (ms: number): string => format(ms, 10)

// The time for a result from today, and the day for an older one.
export const formatMeasuredAt = (at: number, now = new Date()): string => {
  const measured = new Date(at)

  return new Intl.DateTimeFormat(
    undefined,
    measured.toDateString() === now.toDateString()
      ? { timeStyle: "short" }
      : {
          day: "numeric",
          month: "short",
          ...(measured.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const })
        }
  ).format(measured)
}
