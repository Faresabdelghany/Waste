-- Four features removed (2026-12-27): the fill-level Sensors, the Bales, and
-- the Leads and Quotations go with everything that existed only for them:
-- the eight tables (`sensor`, `sensor_pairing`, `fill_reading`; `bale`;
-- `lead`, `lead_activity`, `quotation`, `quotation_line`), the alert rule
-- `fill-threshold`, and the grants on `resources.sensors`, `resources.bales`
-- and `customers.sales`. The owner's decision is that what the features held
-- is deleted with them, so the eight tables are dropped with their rows
-- (their fences, triggers, audit triggers, exclusions and indexes go with
-- them) and no guard refuses: nothing they held is invoiced history. What a
-- Quotation's acceptance made stays as it is: the Customer, the Agreement and
-- its Subscriptions, and the message a sent Quotation queued on the delivery
-- log. A stop a filling container booked stays a stop of its route, and a
-- Ticket a `fill-threshold` alert opened stays a Ticket.
--
-- Hand-written first: what other tables hold of the features is cleared
-- before drizzle-kit's check on an alert's rule is spelt again without
-- `fill-threshold`: the grants on the three modules, the alerts the rule
-- raised with their outbox rows and the pg-boss jobs carrying them, and, after
-- the tables drop, the audit trail of the eight tables. drizzle-kit's
-- statements follow in its order.
DELETE FROM "wms"."role_grant" WHERE "module_key" IN ('resources.sensors', 'resources.bales', 'customers.sales');
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" LIKE 'outbox.alert-%' AND "data"->'payload'->>'rule' = 'fill-threshold';
--> statement-breakpoint
DELETE FROM "wms"."outbox_event" WHERE "aggregate_kind" = 'alert' AND "payload"->>'rule' = 'fill-threshold';
--> statement-breakpoint
DELETE FROM "wms"."alert" WHERE "rule" = 'fill-threshold';
--> statement-breakpoint
ALTER TABLE "wms"."fill_reading" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."sensor" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."sensor_pairing" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."bale" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."lead" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."quotation" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "wms"."fill_reading" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."sensor" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."sensor_pairing" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."bale" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."lead" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."lead_activity" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."quotation" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."quotation_line" CASCADE;
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('sensor', 'sensor_pairing', 'fill_reading', 'bale', 'lead', 'lead_activity', 'quotation', 'quotation_line') OR "parent_table" IN ('sensor', 'sensor_pairing', 'fill_reading', 'bale', 'lead', 'lead_activity', 'quotation', 'quotation_line');
--> statement-breakpoint
ALTER TABLE "wms"."alert" DROP CONSTRAINT "alert_rule_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."alert" ADD CONSTRAINT "alert_rule_one_of" CHECK ("wms"."alert"."rule" in ('route-not-started', 'session-silent', 'licence-expiring', 'ticket-overdue', 'position-stale', 'maintenance-due', 'load-not-received', 'load-weight-mismatch', 'load-overweight', 'route-not-tipped'));
