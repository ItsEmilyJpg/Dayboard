import { useEffect, useState, type ForwardedRef } from "react"

import { CardShell, type CardShellProps } from "~/components/CardShell"
import { Heatmap } from "~/components/Heatmap"
import { PeriodTabs } from "~/components/PeriodTabs"
import { Sparkline } from "~/components/Sparkline"
import type { WidgetChangeHandler } from "~/components/BoardRow"
import { useRemote } from "~/hooks/useRemote"
import { toDayKey } from "~/lib/habit"
import {
  CURRENCY_PERIODS,
  STOCK_PERIODS,
  changeBetween,
  compareTransfer,
  currencyStartDay,
  DEFAULT_FROM,
  DEFAULT_TO,
  fetchRates,
  fetchStock,
  formatDay,
  formatMoney,
  formatPercent,
  formatRate,
  pointsFrom,
  rateOn
} from "~/lib/market"
import {
  activityStats,
  attentionTotal,
  buildActivityWeeks,
  fetchGithubActivity,
  fetchGitlabActivity,
  fetchGitlabAttention,
  hasHostAccess,
  requestHostAccess,
  sumCounts,
  versusAverage,
  type ActivityDay,
  type ActivityStats
} from "~/lib/sources"
import type { ActivityWidget, AttentionWidget, CurrencyWidget, StockWidget } from "~/lib/types"

export type ShellProps = Omit<CardShellProps, "children" | "detail" | "bodyClassName" | "backdrop">

// A card that is waiting on a quote, or was refused one, still has its frame, its title and its period buttons, so the period can be changed while it is down.
const MarketPending = ({ message, loading }: { message: string; loading: boolean }) => (
  <>
    <p className="board-row__value board-row__value--countdown">
      {loading ? "Loading…" : "Unavailable"}
    </p>
    <p className="board-row__meta" role="status">
      {message}
    </p>
  </>
)

const upOrDown = (amount: number): string => (amount > 0 ? "▲" : amount < 0 ? "▼" : "•")

// "As of 14:05" for numbers that are the last answer rather than a fresh one.
const staleNote = (at: number): string =>
  `offline · as of ${new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(at)}`

export const StockCard = ({
  item,
  shell,
  cardRef,
  onWidgetChange
}: {
  item: StockWidget
  shell: ShellProps
  cardRef: ForwardedRef<HTMLElement>
  onWidgetChange?: WidgetChangeHandler | undefined
}) => {
  const { symbol, period } = item.settings
  const remote = useRemote(`${symbol}:${period}`, () => fetchStock(symbol, period))

  const tabs = (
    <PeriodTabs
      label={`${item.title} period`}
      onChange={(next) => {
        void onWidgetChange?.({ ...item, settings: { ...item.settings, period: next } })
      }}
      periods={STOCK_PERIODS}
      value={period}
    />
  )

  if (remote.status !== "ready") {
    return (
      <CardShell {...shell} detail={symbol} ref={cardRef}>
        <MarketPending
          loading={remote.status === "loading"}
          message={remote.status === "error" ? remote.message : "Fetching the latest price"}
        />
        {tabs}
      </CardShell>
    )
  }

  const quote = remote.data
  const change = changeBetween(quote.reference, quote.price)

  return (
    <CardShell
      {...shell}
      backdrop={<Sparkline label={`${symbol} price chart`} points={quote.points} />}
      detail={`${symbol} · ${quote.currency}`}
      ref={cardRef}
    >
      <p className="board-row__value board-row__value--price">
        {formatMoney(quote.price, quote.currency)}
      </p>
      <p className="board-row__meta">
        <span aria-hidden="true">{upOrDown(change.amount)}</span>
        {formatPercent(change.ratio)}
        <span>{formatMoney(change.amount, quote.currency)}</span>
        {remote.stale ? <span>{staleNote(remote.at)}</span> : null}
      </p>
      {tabs}
    </CardShell>
  )
}

export const CurrencyCard = ({
  item,
  shell,
  cardRef,
  onWidgetChange
}: {
  item: CurrencyWidget
  shell: ShellProps
  cardRef: ForwardedRef<HTMLElement>
  onWidgetChange?: WidgetChangeHandler | undefined
}) => {
  const { amount, period, since } = item.settings
  const base = item.settings.from ?? DEFAULT_FROM
  const quote = item.settings.to ?? DEFAULT_TO
  const pair = `${base} → ${quote}`
  const startDay = currencyStartDay(period)
  // The rates are fetched from the earlier of the period's start and the day compared with, so both the chart and the comparison are in one answer.
  const from = since && since < startDay ? since : startDay
  const remote = useRemote(`${base}:${quote}:${from}`, () => fetchRates(base, quote, from))

  const tabs = (
    <PeriodTabs
      label={`${item.title} period`}
      onChange={(next) => {
        void onWidgetChange?.({ ...item, settings: { ...item.settings, period: next } })
      }}
      periods={CURRENCY_PERIODS}
      value={period}
    />
  )

  if (remote.status !== "ready") {
    return (
      <CardShell {...shell} detail={pair} ref={cardRef}>
        <MarketPending
          loading={remote.status === "loading"}
          message={remote.status === "error" ? remote.message : "Fetching the latest rate"}
        />
        {tabs}
      </CardShell>
    )
  }

  const latest = remote.data[remote.data.length - 1]!
  const earlier = rateOn(remote.data, since ?? startDay)!
  const earlierDay = formatDay(toDayKey(new Date(earlier.t)), true)
  const comparison = compareTransfer(amount, earlier.value, latest.value)
  const rounded = Math.round(Math.abs(comparison.differenceCzk))

  const verdict =
    amount <= 0
      ? `${formatPercent(changeBetween(earlier.value, latest.value).ratio)} since ${earlierDay}`
      : rounded === 0
        ? `About the same as on ${earlierDay}`
        : comparison.differenceCzk < 0
          ? `Sending now saves ${formatMoney(rounded, quote, 0)} vs. ${earlierDay}`
          : `Sending now costs ${formatMoney(rounded, quote, 0)} more than ${earlierDay}`

  // The amount and the rate sit in the detail line, so the body holds only the cost, the verdict and the period buttons, which is what fits the standard card.
  const detail = [
    amount > 0 ? `${formatMoney(amount, base, 0)} at ${formatRate(latest.value)}` : pair,
    remote.stale ? staleNote(remote.at) : ""
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <CardShell
      {...shell}
      backdrop={
        <Sparkline
          label={`${base} to ${quote} rate chart`}
          points={pointsFrom(remote.data, startDay)}
        />
      }
      detail={detail}
      ref={cardRef}
    >
      <p className="board-row__value board-row__value--price">
        {amount > 0
          ? formatMoney(comparison.nowCzk, quote, 0)
          : formatMoney(latest.value, quote, 4)}
      </p>
      <p className="board-row__verdict" role="status">
        <span aria-hidden="true">{upOrDown(comparison.differenceCzk)}</span>
        {verdict}
      </p>
      {tabs}
    </CardShell>
  )
}

// --- GitHub and GitLab ------------------------------------------------------------------------

// Whether this browser lets the board talk to a GitLab host, which the person grants from the card in a click.
const useHostAccess = (host: string) => {
  const [state, setState] = useState<"unknown" | "granted" | "denied">("unknown")

  useEffect(() => {
    if (!host) {
      setState("unknown")
      return
    }

    let current = true
    void hasHostAccess(host).then((granted) => {
      if (current) {
        setState(granted ? "granted" : "denied")
      }
    })

    return () => {
      current = false
    }
  }, [host])

  // The browser only shows its question for a call made while the click is still being handled, so nothing is awaited before it.
  const request = () => {
    void requestHostAccess(host).then((granted) => setState(granted ? "granted" : "denied"))
  }

  return { state, request }
}

const AllowButton = ({ host, onClick }: { host: string; onClick: () => void }) => (
  <button className="timer-button" onClick={onClick} type="button">
    Allow access to {host}
  </button>
)

const gitlabSignIn = (host: string) => `https://${host}/users/sign_in`

const number = (value: number, digits = 0) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value)

const longDay = (day: string) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(new Date(`${day}T12:00:00`))

// What one day came to, and how it stands against an ordinary active day.
const ActivityDetail = ({
  day,
  stats,
  isToday
}: {
  day: ActivityDay
  stats: ActivityStats
  isToday: boolean
}) => {
  const versus = versusAverage(day.total, stats.average)
  const average = number(stats.average, 1)

  const comparison =
    day.total === 0
      ? "no contributions, so left out of the average"
      : versus.kind === "above"
        ? `${versus.percent}% above your active-day average of ${average}`
        : versus.kind === "below"
          ? `${versus.percent}% below your active-day average of ${average}`
          : versus.kind === "even"
            ? `right on your active-day average of ${average}`
            : ""

  return (
    <p className="activity-detail" role="status">
      <strong>{isToday ? `Today, ${longDay(day.day)}` : longDay(day.day)}</strong>
      {day.total > 0 ? (
        <span>
          {number(day.total)} contribution{day.total === 1 ? "" : "s"}
          {day.github > 0 && day.gitlab > 0
            ? ` (GitHub ${number(day.github)}, GitLab ${number(day.gitlab)})`
            : ""}
        </span>
      ) : null}
      {comparison ? <span>{comparison}</span> : null}
    </p>
  )
}

export const ActivityCard = ({
  item,
  shell,
  cardRef
}: {
  item: ActivityWidget
  shell: ShellProps
  cardRef: ForwardedRef<HTMLElement>
}) => {
  const { githubUser, gitlabHost, gitlabUser } = item.settings
  const hasGithub = githubUser !== ""
  const hasGitlab = gitlabHost !== "" && gitlabUser !== ""
  const access = useHostAccess(hasGitlab ? gitlabHost : "")

  const github = useRemote(`gh:${githubUser}`, () => fetchGithubActivity(githubUser), hasGithub)
  const gitlab = useRemote(
    `gl:${gitlabHost}:${gitlabUser}`,
    () => fetchGitlabActivity(gitlabHost, gitlabUser),
    hasGitlab && access.state === "granted"
  )

  const className = ["board-row--wide", shell.className].filter(Boolean).join(" ")

  // Pointing at a day shows its numbers; pressing it holds them there until it is pressed again, and today's show when nothing is held.
  const [hovered, setHovered] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)

  if (!hasGithub && !hasGitlab) {
    return (
      <CardShell {...shell} className={className} detail="GitHub + GitLab" ref={cardRef}>
        <p className="board-row__meta">
          Edit this card to name your GitHub user and your GitLab host and user.
        </p>
      </CardShell>
    )
  }

  const weeks = buildActivityWeeks(
    github.status === "ready" ? github.data : {},
    gitlab.status === "ready" ? gitlab.data : {}
  )
  const totals = sumCounts(weeks)
  const stats = activityStats(weeks)
  const days = weeks.flat().filter((day): day is ActivityDay => day !== null)
  const today = days[days.length - 1]
  const shown = days.find((day) => day.day === (hovered ?? pinned)) ?? today
  const waiting =
    (hasGithub && github.status === "loading") || (hasGitlab && gitlab.status === "loading")
  const stale =
    (github.status === "ready" && github.stale) || (gitlab.status === "ready" && gitlab.stale)

  const sources = [hasGithub ? "GitHub" : "", hasGitlab ? "GitLab" : ""].filter(Boolean).join(" + ")

  return (
    <CardShell
      {...shell}
      className={className}
      detail={stale ? `${sources} · offline, last answer` : sources}
      ref={cardRef}
    >
      <p className="board-row__value board-row__value--price">
        {waiting && totals.github + totals.gitlab === 0
          ? "Loading…"
          : new Intl.NumberFormat().format(totals.github + totals.gitlab)}
        <span className="board-row__value-unit"> contributions in the last year</span>
      </p>
      <p className="board-row__meta">
        {hasGithub ? <span>GitHub {new Intl.NumberFormat().format(totals.github)}</span> : null}
        {hasGitlab ? <span>GitLab {new Intl.NumberFormat().format(totals.gitlab)}</span> : null}
      </p>
      <Heatmap
        onHover={setHovered}
        onPin={(day) => setPinned((current) => (current === day ? null : day))}
        selected={hovered ?? pinned}
        weeks={weeks}
      />
      {shown ? <ActivityDetail day={shown} isToday={shown === today} stats={stats} /> : null}
      {stats.best ? (
        <p className="board-row__meta">
          <span>{number(stats.activeDays)} active days</span>
          <span>{number(stats.average, 1)} a day on average</span>
          <span>
            best {number(stats.best.total)} on {longDay(stats.best.day)}
          </span>
        </p>
      ) : null}
      {github.status === "error" ? (
        <p className="board-row__meta" role="status">
          GitHub: {github.message}
        </p>
      ) : null}
      {hasGitlab && access.state === "denied" ? (
        <AllowButton host={gitlabHost} onClick={access.request} />
      ) : null}
      {gitlab.status === "error" ? (
        <p className="board-row__meta" role="status">
          {gitlab.signIn ? (
            <a className="board-row__link" href={gitlabSignIn(gitlabHost)}>
              Sign in to {gitlabHost}
            </a>
          ) : (
            `GitLab: ${gitlab.message}`
          )}
        </p>
      ) : null}
    </CardShell>
  )
}

export const AttentionCard = ({
  item,
  shell,
  cardRef
}: {
  item: AttentionWidget
  shell: ShellProps
  cardRef: ForwardedRef<HTMLElement>
}) => {
  const { host, user } = item.settings
  const configured = host !== "" && user !== ""
  const access = useHostAccess(configured ? host : "")
  const remote = useRemote(
    `attention:${host}:${user}`,
    () => fetchGitlabAttention(host, user),
    configured && access.state === "granted"
  )

  if (!configured) {
    return (
      <CardShell {...shell} detail="GitLab" ref={cardRef}>
        <p className="board-row__meta">Edit this card to name your GitLab host and user.</p>
      </CardShell>
    )
  }

  if (access.state === "denied") {
    return (
      <CardShell {...shell} detail={host} ref={cardRef}>
        <p className="board-row__meta">Dayboard needs your say-so to ask {host}.</p>
        <AllowButton host={host} onClick={access.request} />
      </CardShell>
    )
  }

  if (remote.status !== "ready") {
    return (
      <CardShell {...shell} detail={host} ref={cardRef}>
        {remote.status === "error" && remote.signIn ? (
          <>
            <p className="board-row__meta" role="status">
              {remote.message}
            </p>
            <a className="timer-button" href={gitlabSignIn(host)}>
              Sign in
            </a>
          </>
        ) : (
          <MarketPending
            loading={remote.status !== "error"}
            message={remote.status === "error" ? remote.message : `Asking ${host}`}
          />
        )}
      </CardShell>
    )
  }

  const attention = remote.data
  const total = attentionTotal(attention)
  const base = `https://${host}`
  const name = encodeURIComponent(user)

  const tiles = [
    {
      label: "Review requested",
      count: attention.reviewRequested,
      href: `${base}/dashboard/merge_requests?reviewer_username=${name}&state=opened`
    },
    {
      label: "Assigned",
      count: attention.assigned,
      href: `${base}/dashboard/merge_requests?assignee_username=${name}&state=opened`
    },
    {
      label: "Build failed",
      count: attention.buildFailed,
      href: `${base}/dashboard/merge_requests?author_username=${name}&state=opened`
    },
    {
      label: "Unmergeable",
      count: attention.unmergeable,
      href: `${base}/dashboard/merge_requests?author_username=${name}&state=opened`
    },
    { label: "To-dos", count: attention.todos, href: `${base}/dashboard/todos` }
  ]

  return (
    <CardShell
      {...shell}
      detail={
        total === 0
          ? `${host} · all clear`
          : `${host} · ${total} ${total === 1 ? "thing needs" : "things need"} you`
      }
      ref={cardRef}
    >
      <ul className="attention-tiles">
        {tiles.map((tile) => (
          <li key={tile.label}>
            <a
              className={`attention-tile${tile.count > 0 ? " attention-tile--busy" : ""}`}
              href={tile.href}
            >
              <span className="attention-tile__count">{tile.count}</span>
              <span className="attention-tile__label">{tile.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </CardShell>
  )
}
