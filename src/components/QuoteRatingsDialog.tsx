import { useRef, type CSSProperties, type RefObject } from "react"

import { ScoreFace } from "~/components/BoardRow"
import { useModalFocus } from "~/hooks/useModalFocus"
import { useNow } from "~/hooks/useNow"
import { getPresetCssVars } from "~/lib/colors"
import { DAYS_PER_WEEK, formatWeekRange } from "~/lib/habit"
import {
  QUOTE_SCORES,
  RATING_WEEKS,
  ratingWeeks,
  tallyByQuote,
  tallyScores,
  type QuoteScore,
  type ScoreTally
} from "~/lib/quotes"
import type { QuoteWidget } from "~/lib/types"

interface QuoteRatingsDialogProps {
  isOpen: boolean
  item: QuoteWidget | null
  onClose: () => void
}

const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })

// A share of a full week, as a height within one half of the chart.
const weekShare = (days: number): string => `${(days / DAYS_PER_WEEK) * 100}%`

const countOf = (tally: ScoreTally, score: QuoteScore): number =>
  score === 1 ? tally.fits : score === 0 ? tally.soSo : tally.notToday

const SCORE_CLASS: Record<QuoteScore, string> = {
  1: "fits",
  0: "so-so",
  [-1]: "not-today"
}

// How a quote card's ratings have gone: the last twelve weeks week by week, then each quote on the list by how it was received.
// It reads the card as it is now rather than a copy taken when it opened, so a rating given in another tab shows up here too.
export const QuoteRatingsDialog = ({ isOpen, item, onClose }: QuoteRatingsDialogProps) => {
  const dialogRef = useRef<HTMLElement>(null)

  useModalFocus(isOpen, dialogRef, onClose)

  if (!isOpen || !item) {
    return null
  }

  return <QuoteRatings dialogRef={dialogRef} item={item} onClose={onClose} />
}

// The open dialog keeps the day from the page's shared clock, so one left open over Sunday midnight moves on to the new week like the cards behind it, and a closed one holds no subscription at all.
const QuoteRatings = ({
  dialogRef,
  item,
  onClose
}: {
  dialogRef: RefObject<HTMLElement | null>
  item: QuoteWidget
  onClose: () => void
}) => {
  const now = useNow("day")
  const { ratings = [], quotes } = item.settings
  const weeks = ratingWeeks(ratings, now)
  const shown = weeks.flatMap((week) => week.ratings)
  const totals = tallyScores(shown)
  const byQuote = tallyByQuote(ratings, quotes)
  const mostRated = Math.max(1, ...byQuote.map((row) => row.count))
  const firstDay = weeks[0]?.days[0]

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <section
        aria-labelledby="ratings-dialog-title"
        aria-modal="true"
        className="modal-dialog ratings-dialog"
        data-color-preset={item.colorPreset}
        ref={dialogRef}
        role="dialog"
        style={getPresetCssVars(item.colorPreset) as CSSProperties}
        tabIndex={-1}
      >
        <div className="modal-dialog__header">
          <h2 className="modal-dialog__title" id="ratings-dialog-title">
            Quote ratings
          </h2>
          <p className="modal-dialog__subtitle">
            <bdi>{item.title}</bdi>
            {shown.length > 0
              ? ` · ${shown.length} ${shown.length === 1 ? "day" : "days"} rated in the last ${RATING_WEEKS} weeks`
              : ""}
          </p>
        </div>

        {shown.length === 0 ? (
          <p className="ratings-empty">
            Rate the quote on the card, and how each day landed will gather here.
          </p>
        ) : (
          <div className="ratings-body">
            <ul aria-label="Totals" className="ratings-totals">
              {QUOTE_SCORES.map(({ score, label }) => (
                <li className={`ratings-total ratings-total--${SCORE_CLASS[score]}`} key={score}>
                  <ScoreFace score={score} size={18} />
                  <span className="ratings-total__count">{countOf(totals, score)}</span>
                  <span className="ratings-total__label">{label}</span>
                </li>
              ))}
            </ul>

            {/* A week to a column, split the way a survey's answers are: the days it fit rise from the middle line, the days it didn't drop below it, and the so-so days straddle it.
                Direction carries the score, so the chart reads the same without its colors, and a full column is a week rated every day. */}
            <figure className="ratings-chart">
              <div className="ratings-chart__plot">
                <div aria-hidden="true" className="ratings-chart__scale">
                  <ScoreFace score={1} size={16} />
                  <ScoreFace score={-1} size={16} />
                </div>
                <ol aria-label="Week by week" className="ratings-chart__weeks">
                  {weeks.map((week) => {
                    const tally = tallyScores(week.ratings)
                    const range = formatWeekRange(week.days)
                    const label =
                      week.ratings.length === 0
                        ? `${range}: not rated`
                        : `${range}: ${QUOTE_SCORES.map(
                            ({ score, label }) => `${countOf(tally, score)} ${label.toLowerCase()}`
                          ).join(", ")}`

                    return (
                      <li
                        aria-label={label}
                        className="ratings-chart__week"
                        key={range}
                        title={label}
                      >
                        <span className="ratings-chart__half ratings-chart__half--up">
                          {tally.fits > 0 ? (
                            <span
                              className="ratings-chart__segment ratings-chart__segment--fits"
                              style={{ blockSize: weekShare(tally.fits) }}
                            />
                          ) : null}
                          {tally.soSo > 0 ? (
                            <span
                              className="ratings-chart__segment ratings-chart__segment--so-so"
                              style={{ blockSize: weekShare(tally.soSo / 2) }}
                            />
                          ) : null}
                        </span>
                        <span className="ratings-chart__half ratings-chart__half--down">
                          {tally.soSo > 0 ? (
                            <span
                              className="ratings-chart__segment ratings-chart__segment--so-so"
                              style={{ blockSize: weekShare(tally.soSo / 2) }}
                            />
                          ) : null}
                          {tally.notToday > 0 ? (
                            <span
                              className="ratings-chart__segment ratings-chart__segment--not-today"
                              style={{ blockSize: weekShare(tally.notToday) }}
                            />
                          ) : null}
                        </span>
                      </li>
                    )
                  })}
                </ol>
              </div>
              <figcaption aria-hidden="true" className="ratings-chart__axis">
                <span>{firstDay ? dayFormat.format(firstDay) : ""}</span>
                <span>This week</span>
              </figcaption>
            </figure>
          </div>
        )}

        {byQuote.length > 0 ? (
          <div className="ratings-quotes">
            <h3 className="ratings-quotes__title">By quote</h3>
            <ul className="ratings-quotes__list">
              {byQuote.map((row) => (
                <li className="ratings-quote" key={row.quote}>
                  <p className="ratings-quote__text" dir="auto" title={row.quote}>
                    {row.quote}
                  </p>
                  {/* The split of the quote's ratings, as long as its share of the most-rated quote's, so a line rated once doesn't look as settled as one rated twenty times. */}
                  <div
                    aria-hidden="true"
                    className="ratings-quote__bar"
                    style={{ inlineSize: `${(row.count / mostRated) * 100}%` }}
                  >
                    {QUOTE_SCORES.map(({ score }) =>
                      countOf(row, score) > 0 ? (
                        <span
                          className={`ratings-quote__segment ratings-quote__segment--${SCORE_CLASS[score]}`}
                          key={score}
                          style={{ flexGrow: countOf(row, score) }}
                        />
                      ) : null
                    )}
                  </div>
                  <p className="ratings-quote__counts">
                    {QUOTE_SCORES.map(({ score, label }) => (
                      <span
                        aria-label={`${label}: ${countOf(row, score)}`}
                        className="ratings-quote__count"
                        key={score}
                      >
                        <ScoreFace score={score} size={14} />
                        {countOf(row, score)}
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="modal-dialog__actions">
          <button className="primary-button" onClick={onClose} type="button">
            Done
          </button>
        </div>
      </section>
    </div>
  )
}
