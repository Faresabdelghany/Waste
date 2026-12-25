import type { MouseEvent } from "react"

/**
 * A table row that opens what its own button opens, wherever it is clicked: the button stays, for the keyboard and
 * for what it is called. A click on another control of the row, in a menu it opened, or that ends a text selection
 * is that thing's own. Nothing where the row opens nothing (`open` undefined): then it does not look pressable.
 */
export function rowOpens(open: (() => void) | undefined) {
  if (open === undefined) return {}
  return {
    className: "cursor-pointer",
    onClick: (event: MouseEvent<HTMLTableRowElement>) => {
      const target = event.target as Element
      if (!event.currentTarget.contains(target) || target.closest("button, a, input, label") !== null) return
      if (window.getSelection()?.isCollapsed === false) return
      open()
    },
  }
}
