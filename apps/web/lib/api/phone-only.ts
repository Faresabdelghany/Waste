// Whose work is the phone app's alone (ADR-0014): the web has no page for a
// driver, so it opens no session for an account that could only drive. The
// account and its Login stay, since the phone app signs in with them. Someone
// who drives and also holds an office or a provider's role is judged by that
// role and signs in as before.
import type { Me } from "@waste/contracts/me"
import type { ModuleKey } from "@waste/domain/access/modules"
import type { SystemRoleKey } from "@waste/domain/access/system-roles"

import type { Grants } from "@/lib/modules/grants"

const DRIVER_ROLE: SystemRoleKey = "driver"
const DRIVER_APP: ModuleKey = "operate.driver-app"

/** What /login says to them. */
export const PHONE_ONLY_SENTENCE = "Drivers work in the Driver App on their phone, not on this website. Sign in there with the same e-mail and password."

/** `/me` is read as a type and not checked, so the role is read defensively. */
export function worksOnThePhoneAlone(me: { role?: { key: Me["role"]["key"]; grants?: Grants } | null }): boolean {
  if (me.role?.key === DRIVER_ROLE) return true
  const grants = me.role?.grants ?? []
  return grants.length > 0 && grants.every((grant) => grant.moduleKey === DRIVER_APP)
}

/** `/me` answered an account of the phone app's: its session has ended, and /login says why. */
export class PhoneOnlyAccount extends Error {
  constructor() {
    super(PHONE_ONLY_SENTENCE)
    this.name = "PhoneOnlyAccount"
  }
}
