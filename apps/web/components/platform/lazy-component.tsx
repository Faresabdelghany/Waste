"use client"

// A component whose code is a chunk of its own, asked for when it is first
// drawn or when `preload` says it soon will be. The workspace draws every
// module's page, so what one module, a dialog or a details page needs is
// loaded through this, never imported: imported, it stood between a person
// and the first paint of every page. `preload` is what `next/dynamic` has no
// word for: the workspace asks for the open module's chunks once its rows are
// in, so a click finds them there.
import { lazy, Suspense, type ComponentType, type ReactNode } from "react"

/** A component that may be asked for ahead of its first draw. */
export type Preloadable<P> = ComponentType<P> & { preload?: () => Promise<unknown> }

/** Spelled as a function, not a `ComponentType`: one that reads no props then stands wherever props are handed. */
export type LazyComponent<P> = ((props: P) => ReactNode) & { preload: () => Promise<ComponentType<P>> }

/** `load` names one export of a dynamic import; `fallback` stands in its place until its chunk is in, nothing by default. */
export function lazyComponent<P extends object>(load: () => Promise<ComponentType<P>>, fallback: ReactNode = null): LazyComponent<P> {
  const Loaded = lazy(async () => ({ default: await load() }))
  function Lazy(props: P) {
    return (
      <Suspense fallback={fallback}>
        <Loaded {...props} />
      </Suspense>
    )
  }
  return Object.assign(Lazy, { preload: load })
}

/** Asks for each component's chunk; one that does not arrive is asked for again when it is drawn, so nobody is told here. */
export function preloadAll(components: readonly ({ preload?: () => Promise<unknown> } | null | undefined)[]): void {
  for (const component of components) component?.preload?.().catch(() => {})
}
