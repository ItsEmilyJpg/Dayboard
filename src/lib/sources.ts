import { SignInRequired, cached, type Fetched } from "./market"

// What the activity and GitLab cards read, straight from the browser and with the sessions it already has:
// github.com's public contribution graph, and a GitLab the owner names in the card's dialog.
// No token is asked for or stored, so nothing secret is in the synced board. A page that wants a sign-in says so, and the card says so.

/** Counts by local day, `YYYY-MM-DD`. */
export type DayCounts = Record<string, number>

const GITHUB_USER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const GITLAB_USER_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/
const HOST_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?::\d{1,5})?$/

export const isGithubUser = (value: string): boolean => GITHUB_USER_PATTERN.test(value.trim())
export const isGitlabUser = (value: string): boolean => GITLAB_USER_PATTERN.test(value.trim())

// "https://GitLab.example.com/some/path" and "gitlab.example.com" both name the same host; anything that is not a host reads as empty.
export const normalizeHost = (value: string): string => {
  const bare = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "")

  return HOST_PATTERN.test(bare) ? bare : ""
}

// --- Host access ------------------------------------------------------------------------------

const originPattern = (host: string): string => `https://${host}/*`

export const hasHostAccess = async (host: string): Promise<boolean> => {
  if (!host || typeof chrome === "undefined" || !chrome.permissions) {
    return false
  }

  try {
    return await chrome.permissions.contains({ origins: [originPattern(host)] })
  } catch {
    return false
  }
}

// Must run inside a click: the browser only asks the person in answer to one.
export const requestHostAccess = async (host: string): Promise<boolean> => {
  if (!host || typeof chrome === "undefined" || !chrome.permissions) {
    return false
  }

  try {
    return await chrome.permissions.request({ origins: [originPattern(host)] })
  } catch {
    return false
  }
}

// --- GitHub -----------------------------------------------------------------------------------

const decodeEntities = (value: string): string =>
  value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")

// The graph is a table of cells carrying their date and an id, and a tooltip per cell, tied to it by `for`, whose text holds the count ("4 contributions on December 21st.").
// The text has no year, so the date is taken from the cell.
export const parseGithubContributions = (html: string): DayCounts => {
  const dates = new Map<string, string>()

  for (const cell of html.matchAll(/<td\b[^>]*>/g)) {
    const date = /data-date="(\d{4}-\d{2}-\d{2})"/.exec(cell[0])?.[1]
    const id = /\bid="(contribution-day-component-[^"]+)"/.exec(cell[0])?.[1]

    if (date && id) {
      dates.set(id, date)
    }
  }

  const counts: DayCounts = {}

  for (const tip of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const date = dates.get(tip[1] ?? "")

    if (date) {
      const count = /^\s*(\d[\d,]*)\s+contribution/.exec(decodeEntities(tip[2] ?? ""))?.[1]
      counts[date] = count ? Number(count.replace(/,/g, "")) : 0
    }
  }

  return counts
}

export const githubUrl = (user: string): string =>
  `https://github.com/users/${encodeURIComponent(user.trim())}/contributions`

export const fetchGithubActivity = (
  user: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<Fetched<DayCounts>> => {
  if (!isGithubUser(user)) {
    return Promise.reject(new Error("That doesn’t look like a GitHub username."))
  }

  return cached(
    `github:${user.trim().toLowerCase()}`,
    async () => {
      // With the browser's own cookies the graph includes what the profile counts as private, the same as when looking at it signed in.
      const response = await fetchImpl(githubUrl(user), { credentials: "include" })

      if (!response.ok) {
        throw new Error(
          response.status === 404 ? "No such GitHub user." : `GitHub said ${response.status}.`
        )
      }

      const counts = parseGithubContributions(await response.text())

      if (Object.keys(counts).length === 0) {
        throw new Error("GitHub’s graph couldn’t be read.")
      }

      return counts
    },
    now,
    30 * 60 * 1000
  )
}

// --- GitLab -----------------------------------------------------------------------------------

const gitlabFetch = async (
  host: string,
  path: string,
  fetchImpl: typeof fetch
): Promise<Response> => {
  const response = await fetchImpl(`https://${host}${path}`, {
    credentials: "include",
    headers: { Accept: "application/json" },
    redirect: "follow"
  })

  // A signed-out GitLab answers 401, or sends the page to its sign-in form, which is HTML where JSON was asked for.
  if (
    response.status === 401 ||
    response.status === 403 ||
    response.url.includes("/users/sign_in") ||
    !(response.headers.get("content-type") ?? "").includes("json")
  ) {
    throw new SignInRequired(`Sign in to ${host}.`)
  }

  if (!response.ok) {
    throw new Error(`${host} said ${response.status}.`)
  }

  return response
}

export const parseGitlabCalendar = (body: unknown): DayCounts => {
  const counts: DayCounts = {}

  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    for (const [day, count] of Object.entries(body)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof count === "number" && Number.isFinite(count)) {
        counts[day] = count
      }
    }
  }

  return counts
}

export const fetchGitlabActivity = (
  host: string,
  user: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<Fetched<DayCounts>> => {
  if (!host || !isGitlabUser(user)) {
    return Promise.reject(new Error("Name your GitLab host and username."))
  }

  return cached(
    `gitlab-calendar:${host}:${user.trim()}`,
    async () => {
      const response = await gitlabFetch(
        host,
        `/users/${encodeURIComponent(user.trim())}/calendar.json`,
        fetchImpl
      )

      return parseGitlabCalendar(await response.json())
    },
    now,
    30 * 60 * 1000
  )
}

export interface Attention {
  reviewRequested: number
  assigned: number
  todos: number
  buildFailed: number
  unmergeable: number
}

const listCount = async (host: string, path: string, fetchImpl: typeof fetch): Promise<number> => {
  const response = await gitlabFetch(host, path, fetchImpl)
  const total = Number(response.headers.get("x-total"))

  if (Number.isFinite(total) && response.headers.has("x-total")) {
    return total
  }

  const rows: unknown = await response.json()
  return Array.isArray(rows) ? rows.length : 0
}

interface MergeRequestStub {
  iid: number
  project_id: number
  has_conflicts?: boolean
}

const isStub = (value: unknown): value is MergeRequestStub =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as MergeRequestStub).iid === "number" &&
  typeof (value as MergeRequestStub).project_id === "number"

// "Review requested" leaves out drafts and what you have already approved; "Build failed" and "Unmergeable" are about the merge requests you wrote.
// The pipeline status is only on a merge request fetched by itself, so each of yours open is read once, capped so a long list can't turn a new tab into a crowd of requests.
const OWN_MERGE_REQUEST_CAP = 30

export const fetchGitlabAttention = (
  host: string,
  user: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<Fetched<Attention>> => {
  if (!host || !isGitlabUser(user)) {
    return Promise.reject(new Error("Name your GitLab host and username."))
  }

  const name = encodeURIComponent(user.trim())

  return cached(
    `gitlab-attention:${host}:${user.trim()}`,
    async () => {
      const [reviewRequested, assigned, todos, own] = await Promise.all([
        listCount(
          host,
          `/api/v4/merge_requests?scope=all&state=opened&wip=no&reviewer_username=${name}&not[approved_by_usernames][]=${name}&per_page=1`,
          fetchImpl
        ),
        listCount(
          host,
          `/api/v4/merge_requests?scope=all&state=opened&assignee_username=${name}&per_page=1`,
          fetchImpl
        ),
        listCount(host, "/api/v4/todos?state=pending&per_page=1", fetchImpl),
        gitlabFetch(
          host,
          `/api/v4/merge_requests?scope=all&state=opened&author_username=${name}&per_page=${OWN_MERGE_REQUEST_CAP}`,
          fetchImpl
        ).then((response) => response.json() as Promise<unknown>)
      ])

      const mine = (Array.isArray(own) ? own : []).filter(isStub).slice(0, OWN_MERGE_REQUEST_CAP)

      const details = await Promise.all(
        mine.map(async (stub) => {
          const response = await gitlabFetch(
            host,
            `/api/v4/projects/${stub.project_id}/merge_requests/${stub.iid}`,
            fetchImpl
          )
          const detail = (await response.json()) as {
            has_conflicts?: boolean
            head_pipeline?: { status?: string } | null
            pipeline?: { status?: string } | null
          }

          return {
            failed: (detail.head_pipeline ?? detail.pipeline)?.status === "failed",
            conflicts: detail.has_conflicts === true
          }
        })
      )

      return {
        reviewRequested,
        assigned,
        todos,
        buildFailed: details.filter((detail) => detail.failed).length,
        unmergeable: details.filter((detail) => detail.conflicts).length
      }
    },
    now,
    5 * 60 * 1000
  )
}

export const attentionTotal = (attention: Attention): number =>
  attention.reviewRequested +
  attention.assigned +
  attention.todos +
  attention.buildFailed +
  attention.unmergeable

// --- Heat map ---------------------------------------------------------------------------------

export interface ActivityDay {
  day: string
  github: number
  gitlab: number
  total: number
}

const pad = (value: number) => String(value).padStart(2, "0")
const keyOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// The weeks the map shows, Monday to Sunday like the habit card's, ending with the week that holds today; a week is seven entries and days after today are left out.
export const WEEKS_SHOWN = 53

export const buildActivityWeeks = (
  github: DayCounts,
  gitlab: DayCounts,
  today = new Date()
): (ActivityDay | null)[][] => {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const sinceMonday = (end.getDay() + 6) % 7
  const first = new Date(end)
  first.setDate(first.getDate() - sinceMonday - (WEEKS_SHOWN - 1) * 7)

  const weeks: (ActivityDay | null)[][] = []

  for (let week = 0; week < WEEKS_SHOWN; week += 1) {
    const column: (ActivityDay | null)[] = []

    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = new Date(first)
      date.setDate(first.getDate() + week * 7 + weekday)

      if (date > end) {
        column.push(null)
        continue
      }

      const day = keyOf(date)
      const gh = github[day] ?? 0
      const gl = gitlab[day] ?? 0
      column.push({ day, github: gh, gitlab: gl, total: gh + gl })
    }

    weeks.push(column)
  }

  return weeks
}

export const sumCounts = (weeks: (ActivityDay | null)[][]) =>
  weeks.flat().reduce(
    (sum, day) => ({
      github: sum.github + (day?.github ?? 0),
      gitlab: sum.gitlab + (day?.gitlab ?? 0)
    }),
    { github: 0, gitlab: 0 }
  )

// Four shades above empty, cut at the quartiles of the days that had anything, so a quiet year and a busy one both use the whole range.
export const levelThresholds = (weeks: (ActivityDay | null)[][]): [number, number, number] => {
  const busy = weeks
    .flat()
    .flatMap((day) => (day && day.total > 0 ? [day.total] : []))
    .sort((a, b) => a - b)

  if (busy.length === 0) {
    return [1, 2, 3]
  }

  const at = (fraction: number) =>
    busy[Math.min(busy.length - 1, Math.floor(busy.length * fraction))]!

  return [at(0.25), at(0.5), at(0.75)]
}

export const levelOf = (
  total: number,
  [one, two, three]: [number, number, number]
): 0 | 1 | 2 | 3 | 4 => (total <= 0 ? 0 : total < one ? 1 : total < two ? 2 : total < three ? 3 : 4)

export interface ActivityStats {
  /** Days with at least one contribution. */
  activeDays: number
  total: number
  /** Contributions per active day: days with none are left out, so a quiet week doesn't drag it down. */
  average: number
  best: ActivityDay | null
}

export const activityStats = (weeks: (ActivityDay | null)[][]): ActivityStats => {
  let activeDays = 0
  let total = 0
  let best: ActivityDay | null = null

  for (const day of weeks.flat()) {
    if (day && day.total > 0) {
      activeDays += 1
      total += day.total

      if (!best || day.total > best.total) {
        best = day
      }
    }
  }

  return { activeDays, total, average: activeDays === 0 ? 0 : total / activeDays, best }
}

export interface Versus {
  kind: "none" | "above" | "below" | "even"
  /** How far from the average, in whole percent. */
  percent: number
}

// A day within five percent of the average reads as even, since the average is itself a rounded idea of a normal day.
export const versusAverage = (total: number, average: number): Versus => {
  if (total <= 0 || average <= 0) {
    return { kind: "none", percent: 0 }
  }

  const ratio = total / average

  if (Math.abs(ratio - 1) < 0.05) {
    return { kind: "even", percent: 0 }
  }

  return { kind: ratio > 1 ? "above" : "below", percent: Math.round(Math.abs(ratio - 1) * 100) }
}
