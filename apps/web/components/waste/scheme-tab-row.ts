import type { KeyboardEvent } from "react"

/** A row of a scheme tab's table that opens a route's page, by click and by keyboard. */
export function openableRow(label: string, open: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": `Open ${label}`,
    className: "cursor-pointer hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
    onClick: open,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault()
        open()
      }
    },
  }
}
