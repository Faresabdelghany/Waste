-- Every company's system roles are given the modules added to the vocabulary
-- since it was seeded (@waste/domain/access/modules): the scale house
-- (`operate.scale-house`), the inspections (`operate.inspections`), the
-- weighbridge (`route-studio.weighbridge`), right-sizing
-- (`customers.right-sizing`), the sales pipeline and its Quotations
-- (`customers.sales`), the sensors (`resources.sensors`), the bales
-- (`resources.bales`) and the sales contracts (`commercial.sales-contracts`).
-- A company's system roles and their grants are written only by the seed and
-- by its provisioning, from the domain's charters (`systemGrantRows`), and
-- the API refuses a change to a system role's grants; so a company made
-- before a module existed held no grant on it, and its Company Administrator
-- was refused the module the charter gives it, as every other system role
-- whose charter names one of the eight was. `role_grant.module_key` is text
-- with no CHECK, so drizzle-kit writes nothing here and the file is
-- hand-written whole. Run by the owner, the statement
-- (src/sql/system-role-grants.ts, `systemRoleGrantsOf`) inserts, for every
-- company, each grant its system roles' charters name on the eight modules —
-- one row per role key, module and action, the rows `systemGrantRows` writes
-- for them — that the role does not already hold. It removes nothing and
-- never names a custom role (`system` false, no `key`); the audit trail
-- records each row under its role. The file is found by its name, not its
-- number, which it takes at its turn.
INSERT INTO "wms"."role_grant" ("company_id", "role_id", "module_key", "action")
SELECT r."company_id", r."id", v."module_key", v."action" FROM "wms"."role" AS r JOIN (VALUES
  ('company-administrator', 'commercial.sales-contracts', 'view'),
  ('company-administrator', 'commercial.sales-contracts', 'edit'),
  ('company-administrator', 'commercial.sales-contracts', 'create'),
  ('company-administrator', 'commercial.sales-contracts', 'delete'),
  ('company-administrator', 'customers.right-sizing', 'view'),
  ('company-administrator', 'customers.right-sizing', 'edit'),
  ('company-administrator', 'customers.right-sizing', 'create'),
  ('company-administrator', 'customers.right-sizing', 'delete'),
  ('company-administrator', 'customers.sales', 'view'),
  ('company-administrator', 'customers.sales', 'edit'),
  ('company-administrator', 'customers.sales', 'create'),
  ('company-administrator', 'customers.sales', 'delete'),
  ('company-administrator', 'operate.inspections', 'view'),
  ('company-administrator', 'operate.inspections', 'edit'),
  ('company-administrator', 'operate.inspections', 'create'),
  ('company-administrator', 'operate.inspections', 'delete'),
  ('company-administrator', 'operate.scale-house', 'view'),
  ('company-administrator', 'operate.scale-house', 'edit'),
  ('company-administrator', 'operate.scale-house', 'create'),
  ('company-administrator', 'operate.scale-house', 'delete'),
  ('company-administrator', 'resources.bales', 'view'),
  ('company-administrator', 'resources.bales', 'edit'),
  ('company-administrator', 'resources.bales', 'create'),
  ('company-administrator', 'resources.bales', 'delete'),
  ('company-administrator', 'resources.sensors', 'view'),
  ('company-administrator', 'resources.sensors', 'edit'),
  ('company-administrator', 'resources.sensors', 'create'),
  ('company-administrator', 'resources.sensors', 'delete'),
  ('company-administrator', 'route-studio.weighbridge', 'view'),
  ('company-administrator', 'route-studio.weighbridge', 'edit'),
  ('company-administrator', 'route-studio.weighbridge', 'create'),
  ('company-administrator', 'route-studio.weighbridge', 'delete'),
  ('operations-manager', 'commercial.sales-contracts', 'view'),
  ('operations-manager', 'customers.right-sizing', 'view'),
  ('operations-manager', 'customers.sales', 'view'),
  ('operations-manager', 'operate.inspections', 'view'),
  ('operations-manager', 'operate.inspections', 'edit'),
  ('operations-manager', 'operate.inspections', 'create'),
  ('operations-manager', 'operate.inspections', 'delete'),
  ('operations-manager', 'operate.scale-house', 'view'),
  ('operations-manager', 'operate.scale-house', 'edit'),
  ('operations-manager', 'operate.scale-house', 'create'),
  ('operations-manager', 'operate.scale-house', 'delete'),
  ('operations-manager', 'resources.bales', 'view'),
  ('operations-manager', 'resources.bales', 'edit'),
  ('operations-manager', 'resources.bales', 'create'),
  ('operations-manager', 'resources.sensors', 'view'),
  ('operations-manager', 'resources.sensors', 'edit'),
  ('operations-manager', 'route-studio.weighbridge', 'view'),
  ('operations-manager', 'route-studio.weighbridge', 'edit'),
  ('operations-manager', 'route-studio.weighbridge', 'create'),
  ('operations-manager', 'route-studio.weighbridge', 'delete'),
  ('dispatcher', 'customers.right-sizing', 'view'),
  ('dispatcher', 'customers.sales', 'view'),
  ('dispatcher', 'operate.inspections', 'view'),
  ('dispatcher', 'operate.inspections', 'edit'),
  ('dispatcher', 'operate.inspections', 'create'),
  ('dispatcher', 'operate.scale-house', 'view'),
  ('dispatcher', 'operate.scale-house', 'edit'),
  ('dispatcher', 'operate.scale-house', 'create'),
  ('dispatcher', 'route-studio.weighbridge', 'view'),
  ('dispatcher', 'route-studio.weighbridge', 'edit'),
  ('route-planner', 'customers.right-sizing', 'view'),
  ('route-planner', 'customers.sales', 'view'),
  ('route-planner', 'resources.bales', 'view'),
  ('route-planner', 'resources.sensors', 'view'),
  ('route-planner', 'route-studio.weighbridge', 'view'),
  ('route-planner', 'route-studio.weighbridge', 'edit'),
  ('route-planner', 'route-studio.weighbridge', 'create'),
  ('route-planner', 'route-studio.weighbridge', 'delete'),
  ('fleet-manager', 'operate.inspections', 'view'),
  ('fleet-manager', 'operate.scale-house', 'view'),
  ('fleet-manager', 'resources.bales', 'view'),
  ('fleet-manager', 'resources.bales', 'edit'),
  ('fleet-manager', 'resources.sensors', 'view'),
  ('fleet-manager', 'resources.sensors', 'edit'),
  ('fleet-manager', 'route-studio.weighbridge', 'view'),
  ('customer-service', 'customers.right-sizing', 'view'),
  ('customer-service', 'customers.right-sizing', 'edit'),
  ('customer-service', 'customers.right-sizing', 'create'),
  ('customer-service', 'customers.sales', 'view'),
  ('customer-service', 'customers.sales', 'edit'),
  ('customer-service', 'customers.sales', 'create'),
  ('customer-service', 'operate.inspections', 'view'),
  ('customer-service', 'operate.inspections', 'edit'),
  ('customer-service', 'operate.inspections', 'create'),
  ('customer-service', 'operate.scale-house', 'view'),
  ('customer-service', 'operate.scale-house', 'edit'),
  ('customer-service', 'operate.scale-house', 'create'),
  ('finance-specialist', 'commercial.sales-contracts', 'view'),
  ('finance-specialist', 'commercial.sales-contracts', 'edit'),
  ('finance-specialist', 'commercial.sales-contracts', 'create'),
  ('finance-specialist', 'commercial.sales-contracts', 'delete'),
  ('finance-specialist', 'customers.right-sizing', 'view'),
  ('finance-specialist', 'customers.sales', 'view'),
  ('finance-specialist', 'resources.bales', 'view'),
  ('service-provider-manager', 'route-studio.weighbridge', 'view'),
  ('service-provider-foreman', 'route-studio.weighbridge', 'view'),
  ('integration-writer', 'resources.sensors', 'view'),
  ('integration-writer', 'resources.sensors', 'create'),
  ('integration-writer', 'route-studio.weighbridge', 'view'),
  ('integration-writer', 'route-studio.weighbridge', 'create'),
  ('site-attendant', 'operate.scale-house', 'view'),
  ('site-attendant', 'operate.scale-house', 'edit'),
  ('site-attendant', 'operate.scale-house', 'create')
) AS v ("role_key", "module_key", "action") ON v."role_key" = r."key"
WHERE r."system"
ON CONFLICT ("company_id", "role_id", "module_key", "action") DO NOTHING;
