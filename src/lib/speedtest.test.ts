// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_SPEEDTEST_HOST,
  formatLatency,
  formatMeasuredAt,
  formatSpeed,
  readLastResult,
  runSpeedtest,
  speedtestHost,
  watchLastResult,
  workerSettings,
  writeLastResult,
  type SpeedtestReading,
  type SpeedtestResult
} from "./speedtest"

// Stands in for LibreSpeed's worker: it answers each "status" with whatever report the test has set.
class FakeWorker {
  sent: string[] = []
  terminated = false
  report: Record<string, unknown> = { testState: 0 }
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null

  postMessage(message: string) {
    this.sent.push(message)

    if (message === "status") {
      this.onmessage?.({ data: JSON.stringify(this.report) })
    }
  }

  terminate() {
    this.terminated = true
  }
}

const result: SpeedtestResult = {
  ping: 8,
  jitter: 1.2,
  download: 854,
  upload: 782,
  downloadCurve: [
    { t: 0.5, value: 850 },
    { t: 1, value: 854 }
  ],
  uploadCurve: [{ t: 1, value: 782 }],
  at: 1_000
}

const run = (worker = new FakeWorker()) => {
  const controller = new AbortController()
  const readings: SpeedtestReading[] = []
  const finished = runSpeedtest("speed.example.com", {
    signal: controller.signal,
    onReading: (reading) => readings.push(reading),
    createWorker: () => worker as unknown as Worker
  })
  // Each test looks at how the run ended itself; this only keeps a rejection it has not reached yet from counting as unhandled.
  finished.catch(() => {})

  const report = (status: Record<string, unknown>) => {
    worker.report = status
    vi.advanceTimersByTime(200)
  }

  return { controller, finished, readings, report, worker }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("speedtestHost", () => {
  it("reads an address down to its host, and anything else as CESNET's", () => {
    expect(speedtestHost("https://Speed.example.com/index.html")).toBe("speed.example.com")
    expect(speedtestHost("")).toBe(DEFAULT_SPEEDTEST_HOST)
    expect(speedtestHost("not a host")).toBe(DEFAULT_SPEEDTEST_HOST)
  })
})

describe("workerSettings", () => {
  it("asks only the named server, and for neither an IP lookup nor telemetry", () => {
    const settings = workerSettings("speed.example.com")
    const urls = [settings.url_ping, settings.url_dl, settings.url_ul]

    expect(urls.every((url) => url.startsWith("https://speed.example.com/backend/"))).toBe(true)
    // Without this the server leaves out the header that lets the page read its answer.
    expect(urls.every((url) => url.endsWith("?cors=true"))).toBe(true)
    expect(settings.test_order).not.toContain("I")
    expect(settings.telemetry_level).toBe("disabled")
  })
})

describe("runSpeedtest", () => {
  it("reports each part as it goes and ends with the whole result", async () => {
    const { finished, readings, report, worker } = run()
    expect(worker.sent[0]).toMatch(/^start \{/)

    report({ testState: 2, pingStatus: "8.00", jitterStatus: "1.20", dlStatus: "", ulStatus: "" })
    expect(readings.at(-1)).toMatchObject({ phase: "ping", ping: 8, download: null })

    const ping = { pingStatus: "8.00", jitterStatus: "1.20" }
    report({ testState: 1, ...ping, dlStatus: "850.00", dlProgress: 0.5, ulStatus: "" })
    expect(readings.at(-1)).toMatchObject({ phase: "download", download: 850, upload: null })

    const download = { dlStatus: "854.00", dlProgress: 1 }
    report({ testState: 3, ...ping, ...download, ulStatus: "" })
    expect(readings.at(-1)).toMatchObject({ phase: "upload", download: 854, upload: null })

    report({ testState: 4, ...ping, ...download, ulStatus: "782.00", ulProgress: 1 })
    await expect(finished).resolves.toEqual({ ...result, at: Date.now() })
    expect(worker.terminated).toBe(true)
  })

  it("adds nothing to a curve while its half stands still", () => {
    const { readings, report } = run()
    const status = { testState: 1, pingStatus: "8", jitterStatus: "1", ulStatus: "" }

    report({ ...status, dlStatus: "850.00", dlProgress: 0.5 })
    report({ ...status, dlStatus: "851.00", dlProgress: 0.5 })

    expect(readings.at(-1)!.downloadCurve).toEqual([{ t: 0.5, value: 850 }])
  })

  it("says the server can't be reached when the first ping fails", async () => {
    const { finished, report, worker } = run()

    report({ testState: 2, pingStatus: "Fail", jitterStatus: "Fail", dlStatus: "", ulStatus: "" })

    await expect(finished).rejects.toThrow("Couldn’t reach speed.example.com.")
    expect(worker.terminated).toBe(true)
  })

  it("says the test was cut short when the connection goes partway", async () => {
    const { finished, report } = run()
    const ping = { pingStatus: "8.00", jitterStatus: "1.20" }

    report({ testState: 1, ...ping, dlStatus: "", ulStatus: "" })
    report({ testState: 1, ...ping, dlStatus: "Fail", ulStatus: "" })

    await expect(finished).rejects.toThrow("The test was cut short. Try again.")
  })

  it("gives up on a server that stops answering", async () => {
    const { finished, worker } = run()

    vi.advanceTimersByTime(11_000)

    await expect(finished).rejects.toThrow("Couldn’t reach speed.example.com.")
    expect(worker.terminated).toBe(true)
  })

  it("does not pass off a server that sent nothing as a speed", async () => {
    const { finished, report } = run()

    report({
      testState: 4,
      pingStatus: "8.00",
      jitterStatus: "1.20",
      dlStatus: "0.00",
      dlProgress: 1,
      ulStatus: "0.00",
      ulProgress: 1
    })

    await expect(finished).rejects.toThrow("cut short")
  })

  it("ends the worker, and asks it nothing more, when it is stopped", async () => {
    const { controller, finished, worker } = run()

    controller.abort()
    const asked = worker.sent.length
    vi.advanceTimersByTime(1_000)

    await expect(finished).rejects.toMatchObject({ name: "AbortError" })
    expect(worker.terminated).toBe(true)
    expect(worker.sent).toHaveLength(asked)
  })
})

describe("the last result", () => {
  it("is kept for the server it was measured against", () => {
    writeLastResult("speed.example.com", result)

    expect(readLastResult("speed.example.com")).toEqual(result)
    expect(readLastResult("other.example.com")).toBeNull()
  })

  it("reaches everyone watching that server, from this tab and from another", () => {
    const seen: (SpeedtestResult | null)[] = []
    const stop = watchLastResult("speed.example.com", (next) => seen.push(next))

    writeLastResult("other.example.com", result)
    writeLastResult("speed.example.com", result)
    expect(seen).toEqual([result])

    // Another tab's write is already in localStorage by the time its event arrives here.
    const newer = { ...result, download: 900 }
    const key = "dayboard-speedtest:speed.example.com"
    localStorage.setItem(key, JSON.stringify(newer))
    window.dispatchEvent(new StorageEvent("storage", { key: "dayboard-hidden" }))
    window.dispatchEvent(new StorageEvent("storage", { key }))
    expect(seen).toEqual([result, newer])

    localStorage.clear()
    window.dispatchEvent(new StorageEvent("storage", { key: null }))
    expect(seen).toEqual([result, newer, null])

    stop()
    writeLastResult("speed.example.com", result)
    window.dispatchEvent(new StorageEvent("storage", { key }))
    expect(seen).toHaveLength(3)
  })

  it("reads anything that isn't one as none", () => {
    for (const stored of [
      "not json",
      "[]",
      JSON.stringify({ ...result, download: "fast" }),
      JSON.stringify({ ...result, uploadCurve: [null] })
    ]) {
      localStorage.setItem("dayboard-speedtest:speed.example.com", stored)
      expect(readLastResult("speed.example.com")).toBeNull()
    }
  })
})

describe("formatting", () => {
  it("keeps a decimal only where it says something", () => {
    expect([3.44, 42.71, 854.36].map(formatSpeed)).toEqual(["3.4", "42.7", "854"])
    expect([1.24, 22.4].map(formatLatency)).toEqual(["1.2", "22"])
  })

  it("dates a result by its time today and by its day after that", () => {
    const now = new Date(2026, 2, 4, 15, 0)

    expect(formatMeasuredAt(new Date(2026, 2, 4, 9, 5).getTime(), now)).toContain("9:05")
    expect(formatMeasuredAt(new Date(2026, 2, 3, 9, 5).getTime(), now)).toBe("Mar 3")
    expect(formatMeasuredAt(new Date(2025, 2, 3, 9, 5).getTime(), now)).toBe("Mar 3, 2025")
  })
})
