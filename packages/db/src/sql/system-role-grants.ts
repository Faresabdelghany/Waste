// A module added to the vocabulary after a company was seeded: its system
// roles are given the grants their charters name on it. A company's system
// roles and their grants are written only by the seed and by its provisioning
// (`systemGrantRows`, src/commands/company-defaults.ts), and the API refuses a
// change to a system role's grants, so a module that joins `MODULE_KEYS` later
// reaches a company that already exists only through a migration, which runs
// this statement as the owner over every company. It adds and never removes:
// a row the role already holds stays as it is (the role grant's own key), a
// custom role (`system` false, no `key`) is never named, and the audit trail
// records each row it writes under its role.
import type { ModuleKey } from "@waste/domain/access/modules"
import type { SystemRoleKey } from "@waste/domain/access/system-roles"

import { systemGrants } from "../commands/company-defaults"
import { literal } from "../schema/checks"

/**
 * The statement that gives every company's system roles the grants their
 * charters name on `moduleKeys`, leaving any they already hold: one row of the
 * `VALUES` per role key, module and action, exactly the rows `systemGrantRows`
 * writes for those modules, joined to each company's system role of that key.
 * `roleKeys` narrows it to the roles whose charter changed on modules that
 * already existed, so no other role is granted anything by the change.
 */
export function systemRoleGrantsOf(moduleKeys: readonly ModuleKey[], roleKeys?: readonly SystemRoleKey[]): string {
  const rows = systemGrants().filter((grant) => moduleKeys.includes(grant.moduleKey) && (roleKeys === undefined || roleKeys.includes(grant.roleKey)))
  if (rows.length === 0) throw new Error(`No system role's charter names ${moduleKeys.join(", ")}${roleKeys === undefined ? "" : ` for ${roleKeys.join(", ")}`}: there is nothing to grant`)
  const values = rows.map(({ roleKey, moduleKey, action }) => `(${literal(roleKey)}, ${literal(moduleKey)}, ${literal(action)})`).join(",\n  ")
  return (
    `INSERT INTO "wms"."role_grant" ("company_id", "role_id", "module_key", "action")\n` +
    `SELECT r."company_id", r."id", v."module_key", v."action" FROM "wms"."role" AS r JOIN (VALUES\n  ${values}\n) AS v ("role_key", "module_key", "action") ON v."role_key" = r."key"\n` +
    `WHERE r."system"\n` +
    `ON CONFLICT ("company_id", "role_id", "module_key", "action") DO NOTHING;`
  )
}
