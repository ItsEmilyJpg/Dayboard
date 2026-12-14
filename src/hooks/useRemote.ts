import { useEffect, useState } from "react"

import type { Fetched } from "~/lib/market"

export type Remote<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T; at: number; stale: boolean }

const REFRESH_MS = 15 * 60 * 1000

// Loads once when the card appears or what it asks for changes, then again every quarter hour while the tab is in front, so a tab left open all day does not show yesterday's rate.
// The answer a card already has stays on screen while the next one loads, so switching a period does not flash the card empty.
export const useRemote = <T>(key: string, load: () => Promise<Fetched<T>>): Remote<T> => {
  const [state, setState] = useState<Remote<T>>({ status: "loading" })

  useEffect(() => {
    let cancelled = false

    const run = () => {
      load().then(
        (fetched) => {
          if (!cancelled) {
            setState({ status: "ready", ...fetched })
          }
        },
        (error: unknown) => {
          if (!cancelled) {
            setState({
              status: "error",
              message: error instanceof Error ? error.message : "Couldn’t load"
            })
          }
        }
      )
    }

    run()

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        run()
      }
    }, REFRESH_MS)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
    // `load` is rebuilt every render; `key` names what it fetches.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return state
}
