import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode
} from "react"

import { WidgetIcon } from "~/components/WidgetIcon"
import { getPresetCssVars } from "~/lib/colors"
import type { Widget } from "~/lib/types"

export interface CardShellProps {
  item: Widget
  articleProps?: ComponentPropsWithoutRef<"article"> | undefined
  dragHandleProps?: ComponentPropsWithoutRef<"div"> | undefined
  menuButtonProps?: ComponentPropsWithoutRef<"button"> | undefined
  className?: string | undefined
  style?: CSSProperties | undefined
  bodyClassName?: string | undefined
  detail?: ReactNode
  /** Drawn behind the card's content and out of the pointer's way, such as a chart. */
  backdrop?: ReactNode
  children: ReactNode
}

// The shared card frame: a themed article, the drag frame, and the title/detail header.
// Each widget kind supplies only its body (and an optional detail line), so the wrapper lives in one place instead of being repeated per kind.
export const CardShell = forwardRef<HTMLElement, CardShellProps>(function CardShell(
  {
    item,
    articleProps,
    dragHandleProps,
    menuButtonProps,
    className,
    style,
    bodyClassName,
    detail,
    backdrop,
    children
  },
  ref
) {
  const rowClassName = ["board-row", `board-row--theme-${item.colorPreset}`, className]
    .filter(Boolean)
    .join(" ")

  const combinedStyle = {
    ...style,
    ...getPresetCssVars(item.colorPreset)
  }

  // The frame is an overlay that only covers the padded edge around the content, so dragging starts from the border while the body stays selectable.
  // It only renders when a drag handle is wired up.
  const frame = dragHandleProps ? (
    <div className="board-row__frame" aria-hidden="true" {...dragHandleProps} />
  ) : null

  return (
    <article
      {...articleProps}
      className={rowClassName}
      ref={ref}
      style={combinedStyle}
      data-color-preset={item.colorPreset}
    >
      {frame}
      {backdrop}
      <div className="board-row__header">
        <div className="board-row__identity">
          {/* Titles, like everything typed onto a card, take their direction from their own first letters, so a right-to-left one reads and aligns as it was written. */}
          <h2 className="board-row__title" dir="auto">
            {item.title}
          </h2>
          {detail !== undefined ? <p className="board-row__detail">{detail}</p> : null}
        </div>
        {/* A quiet badge in the card's own accent, so a glance tells the kind apart even when two cards share a color.
            On a card with a menu the badge is also the button that opens it: the one visible way to Edit, Archive and Delete, which are otherwise behind a right-click nothing on the card mentions.
            At rest it shows only the kind; pointing at it, focusing it, or having its menu open swaps in a "more" glyph that says what pressing it does. */}
        {menuButtonProps ? (
          <button className="board-row__badge" type="button" {...menuButtonProps}>
            <WidgetIcon kind={item.kind} size={18} />
            <svg
              aria-hidden="true"
              className="board-row__badge-more"
              fill="currentColor"
              height="18"
              viewBox="0 0 24 24"
              width="18"
            >
              <circle cx="6" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="18" cy="12" r="1.7" />
            </svg>
          </button>
        ) : (
          <span aria-hidden="true" className="board-row__badge">
            <WidgetIcon kind={item.kind} size={18} />
          </span>
        )}
      </div>
      <div className={`board-row__body${bodyClassName ? ` ${bodyClassName}` : ""}`}>{children}</div>
    </article>
  )
})
