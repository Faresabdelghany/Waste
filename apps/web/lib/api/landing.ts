// Where a person goes on the Pilot (Issue #150), as rules and nothing else:
// the sign-in gate (components/auth/sign-in-gate.tsx) and /login
// (components/auth/login-view.tsx) ask these, so what they do is tested here
// and not in a browser.
//
//   the landing — `/me` decides it (`Me.serviceProvider`): a
//                 Service Provider's account lands on its workspace (#291
//                 slice 23), everyone else on the office's pages. A driver
//                 has no landing: their work is the phone app's, and the
//                 session ends before this is asked (phone-only.ts). The
//                 office lands on operations where its role
//                 views anything there, else on the sidebar's first page it
//                 views anything on that is not the Dashboard — a page of
//                 reports is no place to start work, so it is the landing
//                 only of a role that views nothing else — and on
//                 operations, which says it may view nothing, where it views
//                 nothing at all. `/service-provider-workspace` is the
//                 provider's restricted shell;
//   the gate    — with the adapter on, every page but /login and the public
//                 pages under /p/ (ADR-0010: a published project's, for
//                 anyone, no account) needs a session:
//                 nothing but the empty frame (`isFramed`) renders until the
//                 browser's session is read, and a
//                 visitor without one is sent to /login, carrying where they
//                 were going as `?next=`; with the adapter off (fixture mode,
//                 local development, e2e) every page renders as before;
//   the return  — after sign-in the person goes back to `next` when it is a
//                 page of this application, else lands by `/me`. A session
//                 that ended by a sign-out or by the account's refusal
//                 carries no `next`: whoever signs in next lands by their own
//                 `/me`, not on the page the last person left.
import type { Me } from "@waste/contracts/me"
import type { ModuleKey } from "@waste/domain/access/modules"

import { DASHBOARD, navItems, type NavItem, type NavItemId } from "../data/sidebar"
import { PERFORMANCE_MODULE } from "../insight/dashboard"
import { pageModuleIds } from "../modules/manifest"
import { PROVIDER_WORKSPACE_PATH } from "../modules/provider-pages"
import { viewedModules, type Grants } from "@/lib/modules/grants"
import { moduleKeyOf } from "@/lib/modules/keys"
import { isPortalPath, PORTAL_SIGN_IN_PATH } from "./portal-session"
import type { SessionEnding } from "./session"

/** The one page the gate never stands in front of. */
export const SIGN_IN_PATH = "/login"

/** Where a published project's public pages live, `/p/<slug>/…` (ADR-0010): read by anyone, so the gate never stands in front of them. */
export const PUBLIC_PATH_PREFIX = "/p/"

/** Where an invitation's link opens (ADR-0017): the page a new Company's administrator chooses their password on, the link's one-time token in its fragment. */
export const INVITATION_PATH = "/invitation"

/** The link an invitation's one-time token makes on this web: the token in the fragment, which no server and no log is sent. */
export const invitationLinkOf = (origin: string, tokenHash: string): string => `${origin}${INVITATION_PATH}#token_hash=${encodeURIComponent(tokenHash)}`

/** Where a person who forgot their password asks for the link to choose a new one (ADR-0018). */
export const FORGOT_PASSWORD_PATH = "/forgot-password"

/** Where that link opens: the page the new password is chosen on, the link's one-time token in its fragment as an invitation's is. */
export const RESET_PASSWORD_PATH = "/reset-password"

/** The token a password link, an invitation's or a forgotten password's, carries in its fragment, or null where it carries none. */
export function linkTokenOf(hash: string): string | null {
  const token = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).get("token_hash")
  return token === null || token === "" ? null : token
}

/** The pages a person without a session, or without a password they know, has to reach: the portal's sign-in (#382), an invitation's page (ADR-0017) and the two a forgotten password goes through (ADR-0018). */
const SIGNED_OUT_PAGES: readonly string[] = [PORTAL_SIGN_IN_PATH, INVITATION_PATH, FORGOT_PASSWORD_PATH, RESET_PASSWORD_PATH]

/** Whether a path is one of the public pages, which need no session: a published project's, and the pages of a person not signed in yet. */
export const isPublicPath = (pathname: string): boolean => pathname.startsWith(PUBLIC_PATH_PREFIX) || SIGNED_OUT_PAGES.includes(pathname)


export const OFFICE_LANDING = "/operate"

/** What the landing reads of `/me`: the provider, and the role's key and grants, each read defensively. */
export type LandingFacts = Pick<Me, "serviceProvider"> & { role?: (Pick<Me["role"], "key"> & { grants?: Grants }) | null }

/** Whether a role views anything on an office page: the Dashboard's Performance, or one of the modules a workspace's page shows. */
function viewsPage(id: NavItemId, viewed: ReadonlySet<ModuleKey>): boolean {
  if (id === DASHBOARD.id) return viewed.has(PERFORMANCE_MODULE)
  return pageModuleIds(id).some((moduleId) => viewed.has(moduleKeyOf(id, moduleId)))
}

/**
 * The sidebar's pages a role views anything on, by the same reading the
 * landing makes: every page where nothing holds the account back (null
 * grants: fixture mode's office, or the Pilot's while `/me` is unread), and
 * otherwise only those the role views a module of, so a role is never
 * offered a page that would only say it may view nothing there.
 */
export function viewsNavItem(grants: Grants | null): (item: Pick<NavItem, "id">) => boolean {
  if (grants === null) return () => true
  const viewed = viewedModules(grants)
  return (item) => viewsPage(item.id, viewed)
}

/**
 * Where a signed-in person lands when they were going nowhere in particular:
 * a Service Provider's account on its workspace, the office on
 * operations where its role views anything there, else on the sidebar's
 * first page it views anything on, the Dashboard last of them, else on
 * operations, whose page says it may view nothing. A body with no
 * `serviceProvider` or no `role` at all — an API from before it — is no
 * provider's, and one with no grants lands the office on operations: `/me`
 * is read as a type and not checked, so the facts are read defensively.
 */
export function landingOf(me: LandingFacts): string {
  if (me.serviceProvider?.id !== undefined) return PROVIDER_WORKSPACE_PATH
  const grants = me.role?.grants
  if (grants === undefined) return OFFICE_LANDING
  const viewed = viewedModules(grants)
  if (viewsPage("operate", viewed)) return OFFICE_LANDING
  const pages = navItems.filter((item) => viewsPage(item.id, viewed))
  return (pages.find((item) => item.id !== DASHBOARD.id) ?? pages[0])?.href ?? OFFICE_LANDING
}

// Only to parse a relative `next` against: a value that resolves anywhere
// else was naming another origin, however it was spelled.
const OWN_ORIGIN = "https://waste.invalid"

/**
 * The page `next` names when it is one of this application's own — its path,
 * query and fragment, as the URL parser reads them — else null: another
 * origin in any spelling (`//host`, `/\host`, a scheme), a relative path,
 * /login itself, or the root, which only ever leads to the landing.
 */
export function returnPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null
  let url: URL
  try {
    url = new URL(next, OWN_ORIGIN)
  } catch {
    return null
  }
  if (url.origin !== OWN_ORIGIN) return null
  // What is returned is the parsed path, so it is the parsed path that must
  // not name another origin: the parser removes dot segments and turns `\`
  // into `/`, and `/.//host` comes out as the protocol-relative `//host`.
  if (url.pathname.startsWith("//")) return null
  // Next redirects a trailing slash away, so `/login/` is /login too.
  const page = url.pathname.replace(/\/+$/, "")
  if (page === "" || page === SIGN_IN_PATH) return null
  return `${url.pathname}${url.search}${url.hash}`
}

export function afterSignIn(me: LandingFacts, next: string | null | undefined): string {
  return returnPath(next) ?? landingOf(me)
}

/** The office's pages a Service Provider's account still reaches: its account's settings, which its account menu opens. */
const PROVIDER_REACHES = ["/settings"] as const

const under = (pathname: string, path: string): boolean => pathname === path || pathname.startsWith(`${path}/`)

/**
 * Where a Service Provider's account is sent from a page that is not its own,
 * which would otherwise draw the office's sidebar around a refusal and ask
 * the office's endpoints what the account may not read (#704). Null where it
 * may stay — its workspace, its settings, /login, the public pages — and for
 * everyone else: the office, and anyone before /me has answered.
 */
export function landingRedirectOf(me: LandingFacts | null, pathname: string): string | null {
  if (me === null || me.serviceProvider?.id === undefined) return null
  if (pathname === SIGN_IN_PATH || isPublicPath(pathname)) return null
  if (under(pathname, PROVIDER_WORKSPACE_PATH)) return null
  if (PROVIDER_REACHES.some((path) => under(pathname, path))) return null
  return PROVIDER_WORKSPACE_PATH
}

export type GateState = {
  /** Whether the adapter is on (`API_CONFIG`); off, the gate lets every page through. */
  configured: boolean
  /** Whether the browser's stored session has been read. */
  hydrated: boolean
  signedIn: boolean
}

/** What the gate does on a page: render it, render nothing until the stored session is read, or send the visitor to sign in. */
export function gateOf({ configured, hydrated, signedIn }: GateState, pathname: string): "show" | "wait" | "sign-in" {
  if (!configured || pathname === SIGN_IN_PATH || isPublicPath(pathname)) return "show"
  if (!hydrated) return "wait"
  return signedIn ? "show" : "sign-in"
}

/**
 * Whether a page is drawn inside the office's frame — the sidebar and the
 * page beside it —, which the gate shows empty until the page can be drawn:
 * every page but the sign-in, the public pages, the citizen's portal and an
 * Application's letter, which is a sheet of paper.
 */
export function isFramed(pathname: string): boolean {
  return pathname !== SIGN_IN_PATH && !isPublicPath(pathname) && !isPortalPath(pathname) && !pathname.startsWith("/applications/")
}

/**
 * Whether a visitor still carries where they were going: yes while they
 * never signed in here, or their session ran out with nobody to refresh it;
 * no after a sign-out or a refused account, so the next person to sign in
 * lands by their own `/me`. /login drops a `next` from its address when a
 * session ends on it.
 */
export function carriesNext(ended: SessionEnding | null): boolean {
  return ended === null || ended.reason === "expired"
}

/**
 * The sign-in page for a visitor at `here` (a path and query): `/login?next=`
 * while they carry it, else bare `/login`; the portal's own sign-in for a
 * visitor on one of the portal's pages (#382), which lands on the portal.
 */
export function signInTarget(ended: SessionEnding | null, here: string): string {
  if (isPortalPath(here.split(/[?#]/)[0] ?? "")) return PORTAL_SIGN_IN_PATH
  const next = carriesNext(ended) ? returnPath(here) : null
  return next === null ? SIGN_IN_PATH : `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`
}
