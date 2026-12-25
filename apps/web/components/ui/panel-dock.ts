import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react"

/**
 * Where a dialog opened from a side panel, or from the ticket's window, is drawn: over that surface's own area, in
 * its place, never as a second window floating on it over a second dimmed layer. The surface registers itself while
 * it is mounted, and a dialog asks which one is open as it opens — through the page and not React's tree, since a
 * record's edit form and its panel are siblings there.
 */
export type PanelDock = { readonly style: CSSProperties; readonly className: string }

/** A side panel of this width, against the screen's right edge; a wider dialog keeps its own width. */
export const sideDock = (width: string): PanelDock => ({
  style: { top: 0, right: 0, height: "100dvh", minWidth: `min(${width}, 100vw)` },
  className: "rounded-l-4xl border-l",
})

const docks = new Map<HTMLElement, PanelDock>()

/** The surface's own half: known as open for as long as it is mounted. `dock` is a constant of its caller. */
export function useDockHost(dock: PanelDock | undefined, ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current
    if (dock === undefined || element === null) return
    docks.set(element, dock)
    return () => {
      docks.delete(element)
    }
  }, [dock, ref])
}

/** The open surface a dialog is drawn over, taken once as it opens, so it holds still while either of them closes. */
export function useOpenDock(floats: boolean): PanelDock | null {
  const [dock, setDock] = useState<PanelDock | null>(null)
  useLayoutEffect(() => {
    if (floats) return
    // One on its way out is still mounted while it animates; Radix has marked it closed by then.
    const open = [...docks].filter(([element]) => element.dataset.state === "open")
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the page once it is committed, and before it is painted
    setDock(open.at(-1)?.[1] ?? null)
  }, [floats])
  return dock
}
