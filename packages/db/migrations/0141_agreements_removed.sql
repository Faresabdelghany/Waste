-- Agreements removed (2026-12-28), and with them the Subscriptions, their
-- pauses and the Products: a Container is placed at a Property directly from
-- here on. `container_service_placement.subscription_id` becomes
-- `property_id`, and the placement alone says how often it is emptied; a
-- delivery stop's `subscription_id` becomes `service_frequency_id`, the
-- frequency the container is emptied at once the delivery places it. A
-- ticket loses its agreement; a scale ticket loses its party, customer and
-- agreement, and who brought the load is `visitor_name` alone.
--
-- What the kept rows said through the dropped ones is written on them first:
-- a placement takes its subscription's property and, where it named no
-- frequency of its own, its product's, and it ends no later than its
-- subscription and its agreement did, so generation collects what it
-- collected before and stops when it would have; a delivery takes its
-- subscription's product's frequency, and none where that names none; and an
-- account's scale ticket takes the customer's name as its visitor. One thing
-- changes with the subscription: a pause, in force or planned, ends with this
-- file, and its container is collected again. The rest is deleted, the
-- owner's decision: the three tables' rows, the `agreements` import runs with
-- their rows, the grants on `customers.agreements`, the queues of the consumer
-- that applied a granted pause, and the audit trail of the dropped tables.
--
-- drizzle-kit's statements are reordered. `property_id` is added without its
-- `NOT NULL`, which follows the backfill (migrations/README.md); the check on
-- a delivery's subscription leaves before the columns are exchanged; and the
-- keys, indexes, checks and columns leave before the tables, since
-- `DROP TABLE … CASCADE` would take the foreign keys first and their explicit
-- drops would then fail.
DELETE FROM "wms"."role_grant" WHERE "module_key" = 'customers.agreements';
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" = 'outbox.dead' AND "source_name" ~ '^outbox\..+\.registry$';
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" ~ '^outbox\..+\.registry$';
--> statement-breakpoint
DELETE FROM "wms"."import_run_row" AS r USING "wms"."import_run" AS i WHERE i."company_id" = r."company_id" AND i."id" = r."import_run_id" AND i."kind" = 'agreements';
--> statement-breakpoint
DELETE FROM "wms"."import_run" WHERE "kind" = 'agreements';
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_subscription_shape";
--> statement-breakpoint
ALTER TABLE "wms"."import_run" DROP CONSTRAINT "import_run_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP CONSTRAINT "scale_ticket_party_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP CONSTRAINT "scale_ticket_party_shape";
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" ADD COLUMN "property_id" uuid;
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD COLUMN "service_frequency_id" uuid;
--> statement-breakpoint
UPDATE "wms"."container_service_placement" AS p SET "property_id" = s."property_id", "service_frequency_id" = coalesce(p."service_frequency_id", c."service_frequency_id"), "valid_to" = CASE WHEN least(s."valid_to", a."valid_to") > p."valid_from" THEN least(p."valid_to", s."valid_to", a."valid_to") ELSE p."valid_to" END FROM "wms"."subscription" AS s JOIN "wms"."product" AS c ON c."company_id" = s."company_id" AND c."id" = s."product_id" JOIN "wms"."agreement" AS a ON a."company_id" = s."company_id" AND a."id" = s."agreement_id" WHERE s."company_id" = p."company_id" AND s."id" = p."subscription_id";
--> statement-breakpoint
UPDATE "wms"."pickup" AS k SET "service_frequency_id" = c."service_frequency_id" FROM "wms"."subscription" AS s JOIN "wms"."product" AS c ON c."company_id" = s."company_id" AND c."id" = s."product_id" WHERE s."company_id" = k."company_id" AND s."id" = k."subscription_id" AND k."service" = 'deliver' AND c."service_frequency_id" IS NOT NULL;
--> statement-breakpoint
UPDATE "wms"."scale_ticket" AS t SET "visitor_name" = c."name" FROM "wms"."customer" AS c WHERE c."company_id" = t."company_id" AND c."id" = t."customer_id" AND t."visitor_name" IS NULL;
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" ALTER COLUMN "property_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" DROP CONSTRAINT "container_service_placement_subscription_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_subscription_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_agreement_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP CONSTRAINT "scale_ticket_customer_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP CONSTRAINT "scale_ticket_agreement_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."container_service_placement_subscription_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."pickup_subscription_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."ticket_agreement_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."scale_ticket_customer_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."scale_ticket_agreement_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" DROP COLUMN "subscription_id";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP COLUMN "subscription_id";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP COLUMN "agreement_id";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP COLUMN "party";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP COLUMN "customer_id";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket" DROP COLUMN "agreement_id";
--> statement-breakpoint
DROP TABLE "wms"."product" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."agreement" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."subscription" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."subscription_pause" CASCADE;
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" ADD CONSTRAINT "container_service_placement_property_id_fk" FOREIGN KEY ("company_id","project_id","property_id") REFERENCES "wms"."property"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_frequency_id_fk" FOREIGN KEY ("company_id","project_id","service_frequency_id") REFERENCES "wms"."service_frequency"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "container_service_placement_property_id_idx" ON "wms"."container_service_placement" USING btree ("company_id","property_id");
--> statement-breakpoint
CREATE INDEX "pickup_service_frequency_id_idx" ON "wms"."pickup" USING btree ("company_id","service_frequency_id");
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_frequency_shape" CHECK ("wms"."pickup"."service" = 'deliver' or "wms"."pickup"."service_frequency_id" is null);
--> statement-breakpoint
ALTER TABLE "wms"."import_run" ADD CONSTRAINT "import_run_kind_one_of" CHECK ("wms"."import_run"."kind" in ('customers', 'properties', 'containers', 'waste-fractions', 'container-types', 'vehicle-types', 'vehicles', 'drivers', 'collection-calendars', 'planning-areas'));
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('agreement', 'product', 'subscription', 'subscription_pause') OR "parent_table" IN ('agreement', 'product', 'subscription', 'subscription_pause');
