import { PERIOD_LABELS } from "~/lib/market"

// The period is changed on the card itself, the way a note is typed on it, so looking at a different stretch takes one press rather than a trip through the dialog.
export const PeriodTabs = <P extends keyof typeof PERIOD_LABELS>({
  label,
  periods,
  value,
  onChange
}: {
  label: string
  periods: readonly P[]
  value: P
  onChange: (period: P) => void
}) => (
  <div aria-label={label} className="period-tabs" role="group">
    {periods.map((period) => (
      <button
        aria-pressed={period === value}
        className="period-tabs__button"
        key={period}
        onClick={() => onChange(period)}
        type="button"
      >
        {PERIOD_LABELS[period]}
      </button>
    ))}
  </div>
)
