"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useState } from "react"

/**
 * A page's tab, kept in the address under `tab`, so a reload, a link passed
 * on and Back show the tab that was shown. The tab a page opens on is left
 * out of the address, and a tab the page does not offer reads as that one.
 * The address is replaced, not pushed: a tab is not a page Back steps
 * through. A component calling this sits under `<Suspense>` (it reads
 * `useSearchParams`), as every workspace page already does.
 */
export function useTabParam<Tab extends string>(offered: readonly Tab[], opensOn: Tab): readonly [Tab, (tab: string) => void] {
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const isOffered = (value: string | null): value is Tab => value !== null && (offered as readonly string[]).includes(value)
  const [tab, setShown] = useState<Tab>(() => {
    const named = searchParams.get("tab")
    return isOffered(named) ? named : opensOn
  })
  const show = (next: string) => {
    if (!isOffered(next)) return
    setShown(next)
    const query = new URLSearchParams(window.location.search)
    if (next === opensOn) query.delete("tab")
    else query.set("tab", next)
    const search = query.toString()
    window.history.replaceState(window.history.state, "", search === "" ? pathname : `${pathname}?${search}`)
  }
  return [tab, show] as const
}
