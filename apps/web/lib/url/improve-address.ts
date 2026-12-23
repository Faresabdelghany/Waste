// What `/improve?module=<id>` opens (app/improve/page.tsx). Improve has no
// page of its own: a bare `/improve` is the Dashboard's (`/performance`), and
// a module that is a page of its own (`page` in lib/modules/improve.ts:
// Performance, Imports) opens that page. A module the prototype shows on
// Improve's page is shown there, except on the Pilot where no API read backs
// it (`onApi: false`: Intelligence, Autopilot), where the address says it is
// not available yet rather than showing the prototype's records as the
// company's. An id Improve has no module of says so.
import { WORKSPACES } from "@/lib/modules/manifest"
import type { ModuleSpec } from "@/lib/modules/spec"

/** Where a bare `/improve` leads: the sidebar's Dashboard. */
export const IMPROVE_LANDING = "/performance"

export type ImproveAddress =
  | { kind: "page"; href: string }
  | { kind: "workspace"; moduleId: string }
  | { kind: "not-yet"; moduleId: string; spec: ModuleSpec }
  | { kind: "not-found"; moduleId: string }

const modules = WORKSPACES.improve.modules as Readonly<Record<string, ModuleSpec>>

/** The modules of Improve's own page: those that are no page of their own, in the manifest's order. */
export const IMPROVE_PAGE_MODULE_IDS: readonly string[] = Object.entries(modules).flatMap(([id, spec]) => (spec.page === undefined ? [id] : []))

export function improveAddress(moduleId: string | undefined, { onApi }: { onApi: boolean }): ImproveAddress {
  if (moduleId === undefined || moduleId === "") return { kind: "page", href: IMPROVE_LANDING }
  const spec = Object.hasOwn(modules, moduleId) ? modules[moduleId] : undefined
  if (spec === undefined) return { kind: "not-found", moduleId }
  if (spec.page !== undefined) return { kind: "page", href: spec.page }
  if (onApi && spec.onApi === false) return { kind: "not-yet", moduleId, spec }
  return { kind: "workspace", moduleId }
}

/** What the Pilot says at the address of a module no API read backs yet. */
export function moduleNotYetAvailable(spec: Pick<ModuleSpec, "label" | "description">): { title: string; description: string } {
  return {
    title: `${spec.label} is not available yet`,
    description: `${spec.label} — ${lowerFirst(spec.description)} — is planned but not built in this workspace yet, so there is nothing of your company's to show here.`,
  }
}

/** What the address of a module Improve does not have says. */
export function improveModuleNotFound(moduleId: string): { title: string; description: string } {
  return {
    title: "Module not found",
    description: `The Dashboard has no module ${moduleId}, the one this address names.`,
  }
}

const lowerFirst = (text: string) => (text === "" ? text : text[0].toLowerCase() + text.slice(1)).replace(/\.$/, "")
