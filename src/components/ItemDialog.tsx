import { useEffect, useMemo, useRef, useState } from "react"

import { useModalFocus } from "~/hooks/useModalFocus"
import {
  dateTimeInputValueToIsoInstant,
  getSystemTimeZone,
  isoInstantToDateTimeInputValue,
  localizeCountdown,
  resolveCountdown
} from "~/lib/time"
import {
  CURRENCY_CODES,
  CURRENCY_PERIODS,
  DEFAULT_FROM,
  DEFAULT_TO,
  PERIOD_LABELS,
  STOCK_PERIODS,
  isDayKey,
  normalizeSymbol
} from "~/lib/market"
import { toDayKey } from "~/lib/habit"
import { normalizeHost } from "~/lib/sources"
import { DEFAULT_SPEEDTEST_HOST, speedtestHost } from "~/lib/speedtest"
import { quotesToText, textToQuotes } from "~/lib/quotes"
import { msToParts, partsToMs, type DurationParts } from "~/lib/timers"
import type {
  CountdownRepeat,
  CurrencyPeriod,
  QuoteRotation,
  StockPeriod,
  Widget,
  WidgetColorPreset,
  WidgetKind
} from "~/lib/types"
import { widgetRegistry } from "~/lib/widgets"
import { ColorPresetPicker } from "~/components/ColorPresetPicker"
import { DatesField } from "~/components/DatesField"
import { TimeZoneField } from "~/components/TimeZoneField"
import { WidgetIcon } from "~/components/WidgetIcon"

interface ItemDialogProps {
  isOpen: boolean
  item: Widget | null
  mode: "add" | "edit"
  /** Why the last save was refused; the dialog stays open on its draft while this is set, so nothing typed is lost. */
  error?: string | null | undefined
  onClose: () => void
  onSave: (item: Widget) => void
}

// A repeating countdown is stored as the occurrence it was set on, which can be months or years back by now.
// Open it on the occurrence its card is showing instead, so the fields agree with the card and switching it to Never keeps that date rather than reviving the old one.
// The same goes for a date set in another time zone, which the card shows on this zone's calendar (resolving does that too).
const toDraft = (item: Widget | null): Widget | null =>
  item?.kind !== "countdown"
    ? (item ?? null)
    : item.settings.repeat && item.settings.repeat !== "none"
      ? resolveCountdown(item)
      : localizeCountdown(item)

// A date field takes a year of up to six digits unless it is given a latest date, and a stored target is read back as a four-digit one.
// Left open, a slip to 20260 kept the dialog's old target and saved it without a word; with a limit the field stops at four digits, and a longer year that arrives some other way is held by native validation.
const LATEST_DATE_TIME = "9999-12-31T23:59"

// A code the board holds but the list lacks (from an import, say) stays choosable so opening the dialog doesn't change it.
const currencyOptions = (current: string) =>
  (CURRENCY_CODES.includes(current) ? CURRENCY_CODES : [current, ...CURRENCY_CODES]).map((code) => (
    <option key={code} value={code}>
      {code}
    </option>
  ))

export const ItemDialog = ({ isOpen, item, mode, error, onClose, onSave }: ItemDialogProps) => {
  // What the dialog opened on, which for a repeating countdown is the occurrence its card shows rather than the item itself.
  const [openedDraft, setOpenedDraft] = useState<Widget | null>(() => toDraft(item))
  const [draft, setDraft] = useState<Widget | null>(openedDraft)
  // Raw strings for the datetime-local fields so a cleared/intermediate value is shown as typed instead of snapping back to the stored target.
  const [targetInput, setTargetInput] = useState<string | null>(null)
  const [startInput, setStartInput] = useState<string | null>(null)
  const [syncedItem, setSyncedItem] = useState(item)
  const dialogRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const lengthRef = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)

  // Adopt a newly opened item during render (not in an effect) so the dialog body, and the focusable section that useModalFocus wires into, exist on the very first open render.
  // Deferring the draft to an effect left the section null for one render, after which the focus hook's deps never changed again, so focus-move, the focus trap, and Escape-to-close were silently never attached.
  if (item !== syncedItem) {
    const opened = toDraft(item)
    setSyncedItem(item)
    setOpenedDraft(opened)
    setDraft(opened)
    setTargetInput(null)
    setStartInput(null)
  }

  useModalFocus(isOpen, dialogRef, onClose)

  // A new card's name is a placeholder nearly everyone replaces, so select it once focus has landed there: typing replaces it and Enter keeps it.
  // An edit leaves the caret at the end, since an existing name is more often tweaked than rewritten.
  useEffect(() => {
    if (isOpen && mode === "add") {
      nameRef.current?.select()
    }
  }, [isOpen, mode])

  // A timer with no length would read "Time's up" the moment it was saved, and storage reads a zero length back as the default five minutes.
  // Marking the length invalid lets native validation hold the save, the same as an empty required field.
  const isLengthless = draft?.kind === "timer" && draft.settings.durationMs <= 0
  useEffect(() => {
    lengthRef.current?.setCustomValidity(isLengthless ? "Give it a length." : "")
  }, [isLengthless])

  // A name of nothing but spaces passes `required`, and the card it saved had no heading to find it by, the same as a nameless one.
  // The dialog can close and reopen on the same blank name, which makes a new field, so the mark is set again each time it opens.
  const isBlankName = draft !== null && draft.title !== "" && draft.title.trim() === ""
  useEffect(() => {
    nameRef.current?.setCustomValidity(isBlankName ? "Give it a name." : "")
  }, [isBlankName, isOpen])

  // Save stays pinned to the bottom of a dialog that scrolls, so it can be pressed with the end of the form out of sight, and the end is where a refused save says why.
  // Bring that line into view above the pinned row, which the dialog's bottom scroll padding leaves room for.
  // The optional call keeps jsdom (which has no scrollIntoView) out of trouble in tests.
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView?.({ block: "nearest" })
    }
  }, [error])

  const title = useMemo(
    () => (draft ? `${mode === "add" ? "Add" : "Edit"} ${draft.kind}` : ""),
    [draft, mode]
  )

  if (!isOpen || !draft) {
    return null
  }

  const widgetDefinition = widgetRegistry[draft.kind]

  const submitLabel = mode === "add" ? `Save ${draft.kind}` : "Save changes"

  // Every edit makes a new draft, so the draft still being the one the dialog opened on means nothing has been typed or picked, short of a date that is only half entered.
  const isUntouched = draft === openedDraft && targetInput === null && startInput === null

  // What the Starting from field shows right now: the raw string mid-edit, else the stored start.
  const startValue =
    draft.kind === "countdown"
      ? (startInput ?? isoInstantToDateTimeInputValue(draft.settings.startAt ?? ""))
      : ""

  const updateTitle = (title: string) => {
    setDraft((current) => (current ? { ...current, title } : current))
  }

  const updateColorPreset = (colorPreset: WidgetColorPreset) => {
    setDraft((current) => (current ? { ...current, colorPreset } : current))
  }

  // Merge a patch into the draft's settings, leaving the fields the form didn't touch alone.
  // Every field belongs to exactly one kind, so the runtime check both guards a stale draft and is what makes the cast sound: the spread is only reached once `current` really is that kind.
  // An edit saves only the fields `dialogSettings` in src/lib/widgets.ts names, so a field added to this form is added there too.
  const patchSettings = <K extends WidgetKind>(
    kind: K,
    patch: Partial<Extract<Widget, { kind: K }>["settings"]>
  ) => {
    setDraft((current) =>
      current?.kind === kind
        ? ({ ...current, settings: { ...current.settings, ...patch } } as Widget)
        : current
    )
  }

  const updateTimeZone = (timeZone: string) => {
    patchSettings("clock", { timeZone })
  }

  const updateTargetAt = (value: string) => {
    setTargetInput(value)
    const targetAt = dateTimeInputValueToIsoInstant(value)

    // Patching leaves startAt/repeat in place when only the target changes.
    // The fields read and write this device's wall clock, so a date saved from them is a date in this zone.
    if (targetAt) {
      patchSettings("countdown", { targetAt, timeZone: getSystemTimeZone() })
    }
  }

  const updateRepeat = (value: string) => {
    patchSettings("countdown", { repeat: value as CountdownRepeat })
  }

  // Clearing the field is a real choice, not an intermediate state: an empty start drops the progress bar and puts the card back to time remaining.
  // A value that is present but not yet a whole date is mid-typing, so the draft stays as it was.
  const updateStartAt = (value: string) => {
    setStartInput(value)
    const startAt = dateTimeInputValueToIsoInstant(value)

    if (value !== "" && !startAt) {
      return
    }

    patchSettings("countdown", {
      startAt: startAt ?? undefined,
      timeZone: getSystemTimeZone()
    })
  }

  // Saved with its dates and repeat untouched, a countdown keeps the occurrence it is stored by rather than the one on show.
  // They read the same today, but a monthly countdown on the 31st shows the 28th in February, and storing that would move it off the 31st for good.
  // The zone they were set in is kept with them, since a rename from somewhere else has not set them anywhere new.
  const toSaved = (edited: Widget): Widget =>
    edited.kind === "activity"
      ? {
          ...edited,
          settings: {
            githubUser: edited.settings.githubUser.trim(),
            gitlabHost: normalizeHost(edited.settings.gitlabHost),
            gitlabUser: edited.settings.gitlabUser.trim()
          }
        }
      : edited.kind === "attention"
        ? {
            ...edited,
            settings: {
              host: normalizeHost(edited.settings.host)
            }
          }
        : edited.kind === "speedtest"
          ? { ...edited, settings: { host: speedtestHost(edited.settings.host) } }
          : edited.kind === "countdown" &&
              item?.kind === "countdown" &&
              targetInput === null &&
              startInput === null &&
              edited.settings.repeat === item.settings.repeat
            ? {
                ...edited,
                settings: {
                  ...edited.settings,
                  targetAt: item.settings.targetAt,
                  startAt: item.settings.startAt,
                  timeZone: item.settings.timeZone
                }
              }
            : edited

  const updateQuotes = (value: string) => {
    patchSettings("quote", { quotes: textToQuotes(value) })
  }

  const updateRotation = (value: string) => {
    patchSettings("quote", { rotation: value as QuoteRotation })
  }

  const updateDuration = (part: keyof DurationParts, value: number) => {
    setDraft((current) => {
      if (current?.kind !== "timer") {
        return current
      }

      const parts = {
        ...msToParts(current.settings.durationMs),
        [part]: Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
      }
      const durationMs = partsToMs(parts)

      // Changing the length resets the timer so it starts from the new duration.
      return {
        ...current,
        settings: {
          ...current.settings,
          durationMs,
          remainingMs: durationMs,
          running: false,
          endsAt: null
        }
      }
    })
  }

  const updateChime = (chime: boolean) => {
    patchSettings("timer", { chime })
  }

  const updateSymbol = (symbol: string) => {
    patchSettings("stock", { symbol: normalizeSymbol(symbol) })
  }

  const updateStockPeriod = (period: string) => {
    patchSettings("stock", { period: period as StockPeriod })
  }

  const updateAmount = (value: number) => {
    patchSettings("currency", { amount: Number.isFinite(value) ? Math.max(0, value) : 0 })
  }

  // Both ends can't be the same currency, so choosing the other end's swaps it.
  const updateCurrencyEnd = (end: "from" | "to", code: string) => {
    if (draft.kind !== "currency") {
      return
    }

    const current = {
      from: draft.settings.from ?? DEFAULT_FROM,
      to: draft.settings.to ?? DEFAULT_TO
    }
    const other = end === "from" ? "to" : "from"
    patchSettings("currency", {
      [end]: code,
      ...(current[other] === code ? { [other]: current[end] } : {})
    })
  }

  const updateCurrencyPeriod = (period: string) => {
    patchSettings("currency", { period: period as CurrencyPeriod })
  }

  const updateGithubUser = (githubUser: string) => {
    patchSettings("activity", { githubUser })
  }

  const updateGitlabHost = (value: string) => {
    if (draft.kind === "activity") {
      patchSettings("activity", { gitlabHost: value })
    } else {
      patchSettings("attention", { host: value })
    }
  }

  const updateSpeedtestHost = (host: string) => {
    patchSettings("speedtest", { host })
  }

  const updateGitlabUser = (gitlabUser: string) => {
    patchSettings("activity", { gitlabUser })
  }

  // Clearing the day is a real choice: the cost is then compared with the start of the chart's period.
  const updateSince = (value: string) => {
    patchSettings("currency", { since: isDayKey(value) ? value : undefined })
  }

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) {
          return
        }

        // Clicking away from a dialog nothing was done in is only looking, so it closes, and a peek at what a kind offers never leaves a card behind.
        // Once anything has changed, clicking away commits the edit, the same as pressing Save or Enter, so dismissing the dialog feels fluid instead of throwing the work away.
        // Native form validation still blocks the save and keeps the dialog open if a required field is empty.
        if (isUntouched) {
          onClose()
        } else {
          formRef.current?.requestSubmit()
        }
      }}
      onMouseDown={(event) => {
        // The save the press asks for can be refused, by the form over an empty field or by storage, and either way the dialog stays open.
        // The press would otherwise take focus out to the page, beyond the focus trap and the Escape key, and an empty field's validation message would go with it.
        if (event.target === event.currentTarget) {
          event.preventDefault()
        }
      }}
    >
      <section
        aria-labelledby="item-dialog-title"
        aria-modal="true"
        className="modal-dialog"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="modal-dialog__header modal-dialog__header--with-badge">
          <span aria-hidden="true" className="menu-chip menu-chip--large">
            <WidgetIcon kind={draft.kind} size={22} />
          </span>
          <h2 className="modal-dialog__title" id="item-dialog-title">
            {title}
          </h2>
        </div>

        <form
          className="dialog-form"
          ref={formRef}
          onSubmit={(event) => {
            event.preventDefault()
            onSave(toSaved(draft))
          }}
        >
          <div className="form-grid">
            <label className="form-label-group">
              <span>Name</span>
              <input
                dir="auto"
                onChange={(event) => updateTitle(event.currentTarget.value)}
                ref={nameRef}
                required
                type="text"
                value={draft.title}
                placeholder="Give it a name…"
              />
            </label>

            <ColorPresetPicker value={draft.colorPreset} onChange={updateColorPreset} />

            {draft.kind === "clock" ? (
              <TimeZoneField onChange={updateTimeZone} value={draft.settings.timeZone} />
            ) : null}

            {draft.kind === "countdown" ? (
              <>
                <label className="form-label-group">
                  <span>{widgetDefinition.editor.targetLabel}</span>
                  <input
                    max={LATEST_DATE_TIME}
                    onChange={(event) => updateTargetAt(event.currentTarget.value)}
                    required
                    type="datetime-local"
                    value={targetInput ?? isoInstantToDateTimeInputValue(draft.settings.targetAt)}
                  />
                </label>

                <label className="form-label-group">
                  <span>Repeats</span>
                  <select
                    onChange={(event) => updateRepeat(event.currentTarget.value)}
                    value={draft.settings.repeat ?? "none"}
                  >
                    <option value="none">Never</option>
                    <option value="hourly">Hourly</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </label>

                <label className="form-label-group">
                  <span>Starting from</span>
                  <div className="input-adorned">
                    <input
                      max={LATEST_DATE_TIME}
                      onChange={(event) => updateStartAt(event.currentTarget.value)}
                      type="datetime-local"
                      value={startValue}
                    />
                    {startValue !== "" ? (
                      <button
                        aria-label="Clear starting from"
                        className="input-adorned__clear"
                        onClick={() => updateStartAt("")}
                        title="Clear"
                        type="button"
                      >
                        <svg
                          aria-hidden="true"
                          fill="none"
                          height="14"
                          viewBox="0 0 24 24"
                          width="14"
                        >
                          <path
                            d="M6 6l12 12M18 6 6 18"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                          />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                </label>
                <p className="form-note">
                  Optional. Set a start and the card becomes a progress bar filling from there to
                  the target; leave it empty to show the time remaining.
                </p>
              </>
            ) : null}

            {draft.kind === "dates" ? (
              <>
                <DatesField
                  latest={LATEST_DATE_TIME}
                  onChange={(dates) => patchSettings("dates", { dates })}
                  value={draft.settings.dates}
                />
                <p className="form-note">
                  The card puts whichever comes next on top. Leave a time at midnight to count to
                  the day itself.
                </p>

                <div className="option-row">
                  <div className="option-row__text">
                    <label className="option-row__label" htmlFor="item-dates-hide-past">
                      Hide past dates
                    </label>
                    <span className="option-row__hint">
                      Once a date has passed, it leaves the card and stays in this list.
                    </span>
                  </div>
                  <label className="switch">
                    <input
                      checked={draft.settings.hidePast ?? false}
                      className="switch__input"
                      id="item-dates-hide-past"
                      onChange={(event) =>
                        patchSettings("dates", { hidePast: event.currentTarget.checked })
                      }
                      role="switch"
                      type="checkbox"
                    />
                    <span aria-hidden="true" className="switch__track" />
                  </label>
                </div>
              </>
            ) : null}

            {draft.kind === "clock" ? (
              <p className="form-note">Dayboard uses your system clock format automatically.</p>
            ) : null}

            {draft.kind === "stock" ? (
              <>
                <label className="form-label-group">
                  <span>Ticker</span>
                  <input
                    autoCapitalize="characters"
                    maxLength={12}
                    onChange={(event) => updateSymbol(event.currentTarget.value)}
                    pattern="[A-Za-z0-9][A-Za-z0-9.^=\-]{0,11}"
                    required
                    spellCheck={false}
                    title="Letters and numbers, as Yahoo Finance spells the ticker"
                    type="text"
                    value={draft.settings.symbol}
                  />
                </label>
                <label className="form-label-group">
                  <span>Period</span>
                  <select
                    onChange={(event) => updateStockPeriod(event.currentTarget.value)}
                    value={draft.settings.period}
                  >
                    {STOCK_PERIODS.map((period) => (
                      <option key={period} value={period}>
                        {PERIOD_LABELS[period]}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="form-note">
                  Prices come from Yahoo Finance when a tab opens. You can also switch the period on
                  the card.
                </p>
              </>
            ) : null}

            {draft.kind === "currency" ? (
              <>
                <label className="form-label-group">
                  <span>From</span>
                  <select
                    onChange={(event) => updateCurrencyEnd("from", event.currentTarget.value)}
                    value={draft.settings.from ?? DEFAULT_FROM}
                  >
                    {currencyOptions(draft.settings.from ?? DEFAULT_FROM)}
                  </select>
                </label>
                <label className="form-label-group">
                  <span>To</span>
                  <select
                    onChange={(event) => updateCurrencyEnd("to", event.currentTarget.value)}
                    value={draft.settings.to ?? DEFAULT_TO}
                  >
                    {currencyOptions(draft.settings.to ?? DEFAULT_TO)}
                  </select>
                </label>
                <label className="form-label-group">
                  <span>Amount to send ({draft.settings.from ?? DEFAULT_FROM})</span>
                  <input
                    min={0}
                    onChange={(event) => updateAmount(event.currentTarget.valueAsNumber)}
                    onFocus={(event) => event.currentTarget.select()}
                    step="any"
                    type="number"
                    value={String(draft.settings.amount)}
                  />
                </label>
                <label className="form-label-group">
                  <span>Period</span>
                  <select
                    onChange={(event) => updateCurrencyPeriod(event.currentTarget.value)}
                    value={draft.settings.period}
                  >
                    {CURRENCY_PERIODS.map((period) => (
                      <option key={period} value={period}>
                        {PERIOD_LABELS[period]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-label-group">
                  <span>Compare with</span>
                  <div className="input-adorned">
                    <input
                      max={toDayKey(new Date())}
                      onChange={(event) => updateSince(event.currentTarget.value)}
                      type="date"
                      value={draft.settings.since ?? ""}
                    />
                    {draft.settings.since ? (
                      <button
                        aria-label="Clear compare with"
                        className="input-adorned__clear"
                        onClick={() => updateSince("")}
                        title="Clear"
                        type="button"
                      >
                        <svg
                          aria-hidden="true"
                          fill="none"
                          height="14"
                          viewBox="0 0 24 24"
                          width="14"
                        >
                          <path
                            d="M6 6l12 12M18 6 6 18"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                          />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                </label>
                <p className="form-note">
                  Optional. Pick the day you first looked at the price and the card says whether
                  sending today costs more or less than it would have then; leave it empty to
                  compare with the start of the period. Rates come from Frankfurter.
                </p>
              </>
            ) : null}

            {draft.kind === "activity" || draft.kind === "attention" ? (
              <>
                {draft.kind === "activity" ? (
                  <label className="form-label-group">
                    <span>GitHub username</span>
                    <input
                      autoCapitalize="none"
                      onChange={(event) => updateGithubUser(event.currentTarget.value)}
                      pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,38}"
                      spellCheck={false}
                      title="A GitHub username"
                      type="text"
                      value={draft.settings.githubUser}
                    />
                  </label>
                ) : null}
                <label className="form-label-group">
                  <span>GitLab host</span>
                  <input
                    autoCapitalize="none"
                    onChange={(event) => updateGitlabHost(event.currentTarget.value)}
                    pattern="(https?://)?[A-Za-z0-9.:\-]+(/.*)?"
                    placeholder="gitlab.example.com"
                    spellCheck={false}
                    title="The address of your GitLab, such as gitlab.example.com"
                    type="text"
                    value={
                      draft.kind === "activity" ? draft.settings.gitlabHost : draft.settings.host
                    }
                  />
                </label>
                {draft.kind === "activity" ? (
                  <label className="form-label-group">
                    <span>GitLab username</span>
                    <input
                      autoCapitalize="none"
                      onChange={(event) => updateGitlabUser(event.currentTarget.value)}
                      pattern="[A-Za-z0-9_.\-]+"
                      spellCheck={false}
                      title="Your GitLab username, as in your profile address"
                      type="text"
                      value={draft.settings.gitlabUser}
                    />
                  </label>
                ) : null}
                <p className="form-note">
                  {draft.kind === "activity"
                    ? "Leave either one empty to show only the other. "
                    : ""}
                  {draft.kind === "attention"
                    ? "Shows the to-dos on your GitLab home page, by reason. "
                    : ""}
                  Nothing is stored but these names: the card reads GitHub and GitLab with the
                  sessions your browser already has, so sign in there as usual. The first time, the
                  browser asks whether Dayboard may talk to your GitLab.
                </p>
              </>
            ) : null}

            {draft.kind === "speedtest" ? (
              <>
                <label className="form-label-group">
                  <span>Server</span>
                  <input
                    autoCapitalize="none"
                    onChange={(event) => updateSpeedtestHost(event.currentTarget.value)}
                    pattern="(https?://)?[A-Za-z0-9.:\-]+(/.*)?"
                    placeholder={DEFAULT_SPEEDTEST_HOST}
                    spellCheck={false}
                    title="The address of a LibreSpeed server, such as speedtest.cesnet.cz"
                    type="text"
                    value={draft.settings.host}
                  />
                </label>
                <p className="form-note">
                  Any LibreSpeed server works; leave it empty for CESNET&rsquo;s in Prague. A test
                  runs only when you press Start, and can use a gigabyte or more on a fast
                  connection.
                </p>
              </>
            ) : null}

            {draft.kind === "note" ? (
              <p className="form-note">
                Type your note directly on the card &mdash; it saves itself.
              </p>
            ) : null}

            {draft.kind === "stopwatch" ? (
              <p className="form-note">
                Start, pause, and reset the stopwatch with the buttons on the card.
              </p>
            ) : null}

            {draft.kind === "habit" ? (
              <p className="form-note">Mark it done each day on the card to fill in your week.</p>
            ) : null}

            {draft.kind === "todo" ? (
              <p className="form-note">
                Add and check off tasks right on the card. It holds four at a time &mdash; the few
                things you&rsquo;re actually doing today.
              </p>
            ) : null}

            {draft.kind === "timer" ? (
              <>
                <div className="form-label-group">
                  <span>Length</span>
                  <div className="duration-field">
                    {(
                      [
                        { part: "hours", label: "hrs", max: 99 },
                        { part: "minutes", label: "min", max: 59 },
                        { part: "seconds", label: "sec", max: 59 }
                      ] as const
                    ).map(({ part, label, max }) => (
                      <label className="duration-field__part" key={part}>
                        <input
                          aria-label={part}
                          max={max}
                          min={0}
                          ref={part === "hours" ? lengthRef : undefined}
                          onChange={(event) =>
                            updateDuration(part, event.currentTarget.valueAsNumber)
                          }
                          // Typing into a part replaces it, rather than adding digits to what was there and turning 5 minutes and a typed 25 into 525.
                          onFocus={(event) => event.currentTarget.select()}
                          type="number"
                          // Handed over as text, because React leaves a number field alone while what it shows is worth the same number.
                          // An emptied part reads 0, the next digits land after that 0, and as a number 025 was close enough to 25 to be left on show.
                          value={String(msToParts(draft.settings.durationMs)[part])}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="option-row">
                  <div className="option-row__text">
                    <label className="option-row__label" htmlFor="item-timer-chime">
                      Chime when it ends
                    </label>
                    <span className="option-row__hint">
                      Play a soft sound when this timer reaches zero.
                    </span>
                  </div>
                  <label className="switch">
                    <input
                      checked={draft.settings.chime ?? false}
                      className="switch__input"
                      id="item-timer-chime"
                      onChange={(event) => updateChime(event.currentTarget.checked)}
                      role="switch"
                      type="checkbox"
                    />
                    <span aria-hidden="true" className="switch__track" />
                  </label>
                </div>
              </>
            ) : null}

            {draft.kind === "quote" ? (
              <>
                <label className="form-label-group">
                  {/* The one-per-line rule is only in the placeholder, which is gone the moment there is a quote in the box. */}
                  <span>Quotes (one per line)</span>
                  <textarea
                    className="quote-list-input"
                    dir="auto"
                    onChange={(event) => updateQuotes(event.currentTarget.value)}
                    placeholder="One quote per line…"
                    rows={6}
                    value={quotesToText(draft.settings.quotes)}
                  />
                </label>

                <label className="form-label-group">
                  <span>Show a new one</span>
                  <select
                    onChange={(event) => updateRotation(event.currentTarget.value)}
                    value={draft.settings.rotation}
                  >
                    <option value="daily">Each day</option>
                    <option value="open">Every time I open a tab</option>
                  </select>
                </label>
              </>
            ) : null}

            {error ? (
              <p className="form-note form-note--error" ref={errorRef} role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <div className="modal-dialog__actions">
            <button className="secondary-button" onClick={onClose} type="button">
              Cancel
            </button>
            <button className="primary-button" type="submit">
              {submitLabel}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
