-- Commodity sales removed (2026-12-27): the Grades and the Sales Contracts
-- go the way the Bales went in 0135, with everything that existed only for
-- them: the three tables (`commodity_grade`, `sales_contract`,
-- `sales_contract_price`) and the grants on `commercial.sales-contracts`. The
-- owner's decision is that what the feature held is deleted with it, so the
-- tables are dropped with their rows (their fences, triggers, audit triggers,
-- exclusions and indexes go with them) and no guard refuses: a contract was a
-- record of a sale agreed, and nothing was invoiced or settled from one. The
-- buyers stay Customers.
--
-- Hand-written around drizzle-kit's three drops: the grants on the module
-- before them, and the audit trail of the three tables after.
DELETE FROM "wms"."role_grant" WHERE "module_key" = 'commercial.sales-contracts';
--> statement-breakpoint
DROP TABLE "wms"."commodity_grade" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."sales_contract" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."sales_contract_price" CASCADE;
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('commodity_grade', 'sales_contract', 'sales_contract_price') OR "parent_table" IN ('commodity_grade', 'sales_contract', 'sales_contract_price');
