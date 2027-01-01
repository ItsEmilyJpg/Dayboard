// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BoardRow } from "./BoardRow"
import { writeLastResult } from "~/lib/speedtest"
import type { SpeedtestWidget } from "~/lib/types"

// Stands in for LibreSpeed's worker, answering each "status" with the report the test has set.
class FakeWorker {
  static made: FakeWorker[] = []
  terminated = false
  report: Record<string, unknown> = { testState: 0 }
  onmessage: ((event: { data: string }) => void) | null = null

  constructor(readonly url: string) {
    FakeWorker.made.push(this)
  }

  postMessage(message: string) {
    if (message === "status") {
      this.onmessage?.({ data: JSON.stringify(this.report) })
    }
  }

  terminate() {
    this.terminated = true
  }
}

const widget: SpeedtestWidget = {
  id: "speed",
  kind: "speedtest",
  title: "Internet speed",
  colorPreset: "sky",
  settings: { host: "speed.example.com" }
}

const last = {
  ping: 8,
  jitter: 1.2,
  download: 854,
  upload: 782,
  downloadCurve: [
    { t: 0.5, value: 850 },
    { t: 1, value: 854 }
  ],
  uploadCurve: [
    { t: 0.5, value: 790 },
    { t: 1, value: 782 }
  ],
  at: Date.now()
}

const report = async (status: Record<string, unknown>) => {
  FakeWorker.made.at(-1)!.report = status
  await act(async () => vi.advanceTimersByTimeAsync(200))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("Worker", FakeWorker)
  FakeWorker.made = []
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("the speed test card", () => {
  it("measures nothing until its button is pressed", async () => {
    render(<BoardRow item={widget} now={new Date()} />)
    await act(async () => vi.advanceTimersByTimeAsync(60_000))

    expect(FakeWorker.made).toHaveLength(0)
    expect(screen.getByText("speed.example.com")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument()
  })

  it("opens on the last result, with a chart each way", () => {
    writeLastResult("speed.example.com", last)
    const { container } = render(<BoardRow item={widget} now={new Date()} />)

    expect(container).toHaveTextContent("854 Mbps")
    expect(container).toHaveTextContent("782 Mbps")
    expect(container).toHaveTextContent("Ping 8 ms")
    expect(container).toHaveTextContent("Jitter 1.2 ms")
    expect(screen.getByRole("img", { name: "Download speed during the test" })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: "Upload speed during the test" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Test again" })).toBeInTheDocument()
  })

  it("shows a run as it goes, then keeps its result", async () => {
    const { container } = render(<BoardRow item={widget} now={new Date()} />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))

    const ping = { pingStatus: "9.00", jitterStatus: "0.50" }
    await report({ testState: 1, ...ping, dlStatus: "120.40", dlProgress: 0.4, ulStatus: "" })
    expect(screen.getByRole("status")).toHaveTextContent("Measuring download")
    expect(container).toHaveTextContent("120 Mbps")

    await report({
      testState: 4,
      ...ping,
      dlStatus: "121.00",
      dlProgress: 1,
      ulStatus: "30.50",
      ulProgress: 1
    })
    expect(container).toHaveTextContent("30.5 Mbps")
    expect(screen.getByRole("status")).toHaveTextContent("Download 121 Mbps, upload 30.5 Mbps")
    expect(screen.getByRole("button", { name: "Test again" })).toBeInTheDocument()

    cleanup()
    expect(render(<BoardRow item={widget} now={new Date()} />).container).toHaveTextContent(
      "121 Mbps"
    )
  })

  it("shows a result on every card that names the same server", async () => {
    render(
      <>
        <BoardRow item={widget} now={new Date()} />
        <BoardRow item={{ ...widget, id: "copy", title: "Copy" }} now={new Date()} />
      </>
    )
    const [own, copy] = screen.getAllByRole("article")
    fireEvent.click(within(own!).getByRole("button", { name: "Start" }))

    await report({
      testState: 4,
      pingStatus: "9.00",
      jitterStatus: "0.50",
      dlStatus: "121.00",
      dlProgress: 1,
      ulStatus: "30.50",
      ulProgress: 1
    })

    expect(own).toHaveTextContent("121 Mbps")
    expect(copy).toHaveTextContent("121 Mbps")
    // Only the card that was asked to measure reads its result out.
    expect(within(own!).getByRole("status")).toHaveTextContent("Download 121 Mbps")
    expect(within(copy!).getByRole("status")).toBeEmptyDOMElement()
  })

  it("goes back to the last result when a run is stopped or fails", async () => {
    writeLastResult("speed.example.com", last)
    const { container } = render(<BoardRow item={widget} now={new Date()} />)

    fireEvent.click(screen.getByRole("button", { name: "Test again" }))
    expect(container).not.toHaveTextContent("854 Mbps")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })))
    expect(FakeWorker.made[0]!.terminated).toBe(true)
    expect(container).toHaveTextContent("854 Mbps")
    expect(screen.queryByRole("alert")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Test again" }))
    await report({ testState: 2, pingStatus: "Fail", dlStatus: "", ulStatus: "" })
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t reach speed.example.com.")
    expect(container).toHaveTextContent("854 Mbps")
  })

  it("ends a run when the card leaves the board or is pointed at another server", () => {
    const { rerender, unmount } = render(<BoardRow item={widget} now={new Date()} />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))

    rerender(
      <BoardRow item={{ ...widget, settings: { host: "other.example.com" } }} now={new Date()} />
    )
    expect(FakeWorker.made[0]!.terminated).toBe(true)

    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    unmount()
    expect(FakeWorker.made[1]!.terminated).toBe(true)
  })
})
