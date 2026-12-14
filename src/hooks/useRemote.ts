import { useEffect, useState } from "react"

import type { Fetched } from "~/lib/market"

export type Remote<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string; signIn: boolean }
  | { status: "ready"; data: T; at: number; stale: boolean }

const REFRESH_MS = 15 * 60 * 1000

// Loads once when the card appears or what it asks for changes, then again every quarter hour while the tab is in front, so a tab left open all day does not show yesterday's rate.
// The answer a card already has stays on screen while the next one loads, so switching a period does not flash the card empty.
// A card that is not ready to ask (`enabled` false, for want of a name or a permission) stays idle and asks nothing.
export const useRemote = <T>(
  key: string,
  load: () => Promise<Fetched<T>>,
  enabled = true
): Remote<T> => {
  const [state, setState] = useState<Remote<T>>({ status: enabled ? "loading" : "idle" })

  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle" })
      return
    }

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
              message: error instanceof Error ? error.message : "Couldn’t load",
              signIn: error instanceof Error && error.name === "SignInRequired"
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
  }, [key, enabled])

  return state
}
