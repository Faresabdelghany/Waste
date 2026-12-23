// An API Client is a company's machine principal (M8 of #293, ADR-0012): a
// User Account of kind `api-client` that no Login is ever bound to, held to
// one project and to its role's grants, which presents an API Key as its
// bearer token instead of a Login's access token. Everything a request does
// under it is written by its account, so the audit trail names it as it
// names a person.
//
// What it may never do, whatever its role grants: administer accounts. A key
// that could invite a user, change a role's matrix or mint another key could
// widen itself, and a leaked key would become a way in that outlives its
// revocation. So the modules that administer accounts are withheld from a
// machine principal's grant set when it is resolved, and every route they
// guard refuses it as it refuses any role that lacks the grant.
import type { Grant } from "./grants"
import type { ModuleKey } from "./modules"

/** The modules that administer accounts, roles and keys: never a machine principal's, whatever its role grants. */
export const MACHINE_WITHHELD_MODULES: readonly ModuleKey[] = ["configure.access", "service-providers.service-provider-workspace"]

/** A machine principal's grant set: its role's, less the modules that administer accounts. */
export function machineGrants(grants: readonly Grant[]): Grant[] {
  return grants.filter((grant) => !MACHINE_WITHHELD_MODULES.includes(grant.moduleKey))
}

/** What every API Key begins with, so a key is told from a Login's access token (a JWT, `eyJ…`) by its first characters. */
export const API_KEY_PREFIX = "wsk_"

/** How many of a key's last characters the office sees, to tell two keys apart: the hint, never enough of it to use. */
export const API_KEY_HINT_CHARS = 4

/** What a key that is not one, or no longer one, is told: the same sentence for a malformed key, an unknown one, a revoked one and one whose client is switched off, so a refusal says nothing about which keys exist. */
export const API_KEY_REFUSED = "The API key is not one this API accepts: it is malformed, unknown or revoked, or its API client is deactivated"

/** What a request that names an API Client as a person is told: an assignee, a team member, a driver's login. */
export const NOT_A_PERSON = "An API client is not a person: pick a user account a person signs in to"
