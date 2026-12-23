// The citizen portal's side of a session (#382). A Login bound to a Portal
// Account signs in by magic link at /portal/sign-in, and its token carries
// the Customer under the hook's claim (`PORTAL_CUSTOMER_CLAIM`): that is how
// the web tells a portal session from the office's before it asks the API
// anything. The claim is read off the token unverified, to choose which
// pages and which reads; the API verifies the token and decides every
// request (the office's routes refuse a portal token, the portal's door an
// office one).
//
// A portal session lives under /portal alone: it never reads `/me`, never
// starts the record store's reads, and any other page sends it to /portal.
// An office session keeps /portal as the fixture preview the Citizen Portal
// module opens; it never reaches the portal's own reads, which the API
// refuses it.
import { PORTAL_CUSTOMER_CLAIM, PORTAL_PATH } from "@waste/domain/access/portal"
import type { PropertyPartyRole } from "@waste/domain/registry/vocabulary"

import { claimsOf, type ApiSession } from "./auth"

export { PORTAL_PATH }

/** Where a customer asks for a link, and where the link brings them back. Public: the gate never stands in front of it. */
export const PORTAL_SIGN_IN_PATH = `${PORTAL_PATH}/sign-in`

/** The Customer a session's token names, or null for an office session (or no session). */
export function portalCustomerOf(session: Pick<ApiSession, "accessToken"> | null): string | null {
  if (session === null) return null
  const metadata = claimsOf(session.accessToken)?.app_metadata
  if (typeof metadata !== "object" || metadata === null) return null
  const customer = (metadata as Record<string, unknown>)[PORTAL_CUSTOMER_CLAIM]
  return typeof customer === "string" && customer !== "" ? customer : null
}

export const isPortalSession = (session: Pick<ApiSession, "accessToken"> | null): boolean => portalCustomerOf(session) !== null

/** Whether a path is one of the portal's pages. */
export const isPortalPath = (pathname: string): boolean => pathname === PORTAL_PATH || pathname.startsWith(`${PORTAL_PATH}/`)

/** Where a portal session on `pathname` is sent instead, or null where it may stay: the portal's own pages. */
export function portalRedirectOf(portal: boolean, pathname: string): string | null {
  return portal && !isPortalPath(pathname) ? PORTAL_PATH : null
}

/** What the sign-in says once a link was asked for: the same whether or not the address has a Login, so it says nothing of who does. */
export const LINK_SENT = "If this address has a portal account, a sign-in link is on its way. Open it on this device; it works once and runs out within the hour."

/** Auth's refusal of a link that came back, in words for the customer: spent or run out is the common case, and its remedy is a new link. */
export function linkRefusedSentence(refused: string): string {
  return /expired|invalid/i.test(refused) ? "This sign-in link has run out or was used already. Ask for a new one below." : `The sign-in link was refused: ${refused}`
}

const ROLE_WORDS: Record<PropertyPartyRole, string> = { owner: "Owner", payer: "Payer", tenant: "Tenant", administrator: "Administrator", "service-contact": "Service contact" }

/** A property's roles for its customer, as the portal lists them: "Owner and payer". */
export function portalRolesSentence(roles: readonly PropertyPartyRole[]): string {
  const words = roles.map((role, index) => {
    const word = ROLE_WORDS[role] ?? role
    return index === 0 ? word : word.toLowerCase()
  })
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
}
