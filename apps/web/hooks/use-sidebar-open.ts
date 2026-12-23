"use client"

// Whether the sidebar is open or collapsed to its icons. Every page mounts a
// sidebar of its own, so the choice is kept outside them, in localStorage, and
// survives navigation and a reload; other tabs follow through the `storage`
// event. A storage that refuses the write leaves the choice to this session.
import { useSyncExternalStore } from "react"

import { persistedStore } from "@/lib/persisted-store"
import { SIDEBAR_STORAGE_KEY } from "@/lib/storage-keys"

const kept = persistedStore<boolean>(SIDEBAR_STORAGE_KEY, {
  parse: (raw) => (raw === "open" ? true : raw === "collapsed" ? false : null),
  serialize: (open) => (open ? "open" : "collapsed"),
})

const listeners = new Set<() => void>()
/** The choice as last made here or read; undefined until either. */
let current: boolean | undefined

function snapshot(): boolean {
  current ??= kept.read() ?? true
  return current
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== SIDEBAR_STORAGE_KEY) return
    current = undefined
    listener()
  }
  listeners.add(listener)
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

export function setSidebarOpen(open: boolean): void {
  current = open
  kept.write(open)
  for (const listener of listeners) listener()
}

export function useSidebarOpen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true)
}
