-- Every company's Service Provider Foreman is given view on the provider
-- prices (`commercial.service-provider-prices`) and the settlements
-- (`commercial.settlements`), which its charter now names
-- (@waste/domain/access/system-roles), so a provider's foreman reads its own
-- provider's Prices & settlements page as the provider's manager does. A
-- company's system roles and their grants are written only by the seed and by
-- its provisioning, from the charters, and the API refuses a change to a
-- system role's grants, so a company made before the charter changed reaches
-- the two grants only through this file, as 0126 gave the modules added
-- since a company was seeded. Read only: no create, edit or delete, and the
-- API fences every row to the account's own provider. Run by the owner, the
-- statement (src/sql/system-role-grants.ts, `systemRoleGrantsOf` narrowed to
-- the foreman) inserts the two rows for each company's system role keyed
-- `service-provider-foreman` that does not already hold them; it removes
-- nothing, names no other role and never a custom one (`system` false, no
-- `key`), and the audit trail records each row under its role. drizzle-kit
-- writes nothing for it (`role_grant.module_key` is text with no CHECK), so
-- the file is hand-written whole.
INSERT INTO "wms"."role_grant" ("company_id", "role_id", "module_key", "action")
SELECT r."company_id", r."id", v."module_key", v."action" FROM "wms"."role" AS r JOIN (VALUES
  ('service-provider-foreman', 'commercial.service-provider-prices', 'view'),
  ('service-provider-foreman', 'commercial.settlements', 'view')
) AS v ("role_key", "module_key", "action") ON v."role_key" = r."key"
WHERE r."system"
ON CONFLICT ("company_id", "role_id", "module_key", "action") DO NOTHING;
