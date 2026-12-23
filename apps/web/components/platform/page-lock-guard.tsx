"use client"

// Radix locks the page under a modal layer — a dialog, a menu, a select — by
// setting `pointer-events: none` on <body>, and gives the page back when the
// last layer closes. When a dialog is opened from a menu's item the two
// layers' clean-ups can cross, and the lock is left on with nothing open: the
// page looks right and no click lands until it is reloaded (seen on a route's
// Actions › Reschedule, about once in a hundred). This releases a lock that
// nothing holds, and only that: while any layer is open, or still closing, it
// leaves the lock alone.
import { useEffect } from "react"

/** A layer that holds the lock: Radix marks each open one, and a popper's wrapper stays for as long as its content does. */
const OPEN_LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"], [data-radix-popper-content-wrapper]'

/** Longer than a layer's closing animation, so a layer on its way out is gone before the lock is judged. */
const SETTLE_MS = 400

export function PageLockGuard() {
  useEffect(() => {
    const body = document.body
    let timer: number | undefined
    const judge = () => {
      timer = undefined
      if (body.style.pointerEvents === "none" && document.querySelector(OPEN_LAYER) === null) body.style.pointerEvents = ""
    }
    // The lock is a change of the body's style, and a layer closing is its portal leaving the body: either asks again.
    const observer = new MutationObserver(() => {
      if (body.style.pointerEvents !== "none") return
      window.clearTimeout(timer)
      timer = window.setTimeout(judge, SETTLE_MS)
    })
    observer.observe(body, { attributes: true, attributeFilter: ["style"], childList: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [])
  return null
}
