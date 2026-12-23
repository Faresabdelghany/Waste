-- The recycling centres' check-in removed (2026-12-19): the Site Visit
-- ledger, the register of Access Credentials and the projects' Visit Rules go
-- with everything that existed only for them: the six tables, the billable
-- event's `visit` kind with its `visit_id` and the `visit-voided` cancel
-- reason, the product's `visit` unit, the outbox's two `site-visit-*` kinds
-- and their `site-visit` aggregate, and the grants on `operate.site-visits`
-- and `customers.site-access`. The owner's decision is that what the feature
-- held is deleted with it, so the six tables are dropped with their rows
-- (their fences, triggers, audit triggers and indexes go with them), and the
-- hand-written statements clear what other tables hold of the feature before
-- drizzle-kit's checks are spelt again without its values. drizzle-kit's
-- statements keep its order but for one move: the billable event loses its
-- visit key, index, checks and column before the tables drop, since
-- `DROP TABLE … CASCADE` would take the key first and the explicit drop of
-- it would then fail.
--
-- Hand-written guard first (migrations/README.md, "A column dropped from a
-- table already applied"): a `visit` event an invoice line names, a
-- settlement line names or a reversal undoes is invoiced history and never
-- deleted silently, so the migration refuses while one stands; nor does it
-- delete a product sold per visit that anything but its price rows and the
-- feature's own rows still names (a subscription, an invoice line, a
-- quotation line, …), which the guard finds through the product's foreign
-- keys. Whoever has such a database decides first: credit the invoice and
-- remove the rows, or give the product another unit. Everything else of the
-- feature is deleted: its events never invoiced, its outbox rows with their
-- pg-boss jobs and queues, its grants, the products sold per visit with
-- their price rows, and the audit trail of the six tables. The Site
-- attendant keeps its grant on the scale house's window, and its seeded
-- description follows its charter where the company has not rewritten it.
DO $$
DECLARE
  billed int;
  first record;
  fk record;
  used int;
BEGIN
  SELECT count(*) INTO billed FROM "wms"."billable_event" AS e WHERE e."kind" = 'visit' AND (EXISTS (SELECT 1 FROM "wms"."invoice_line" AS l WHERE l."company_id" = e."company_id" AND l."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."settlement_line" AS s WHERE s."company_id" = e."company_id" AND s."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."billable_event" AS r WHERE r."company_id" = e."company_id" AND r."reverses_event_id" = e."id"));
  IF billed > 0 THEN
    SELECT e."company_id", e."id" INTO first FROM "wms"."billable_event" AS e WHERE e."kind" = 'visit' AND (EXISTS (SELECT 1 FROM "wms"."invoice_line" AS l WHERE l."company_id" = e."company_id" AND l."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."settlement_line" AS s WHERE s."company_id" = e."company_id" AND s."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."billable_event" AS r WHERE r."company_id" = e."company_id" AND r."reverses_event_id" = e."id")) ORDER BY e."company_id", e."id" LIMIT 1;
    RAISE EXCEPTION 'billable_event holds % visit event(s) that an invoice line, a settlement line or a reversal names (the first: company %, event %); they are invoiced history, so credit and remove them before the recycling centres'' visits are removed', billed, first.company_id, first.id;
  END IF;
  FOR fk IN SELECT c."conrelid"::regclass AS "tbl", a."attname" AS "col" FROM pg_catalog.pg_constraint AS c CROSS JOIN LATERAL unnest(c."conkey", c."confkey") AS k ("child", "parent") JOIN pg_catalog.pg_attribute AS a ON a."attrelid" = c."conrelid" AND a."attnum" = k."child" JOIN pg_catalog.pg_attribute AS pa ON pa."attrelid" = c."confrelid" AND pa."attnum" = k."parent" WHERE c."contype" = 'f' AND c."confrelid" = 'wms.product'::regclass AND pa."attname" = 'id' AND c."conrelid" NOT IN ('wms.price_list_row'::regclass, 'wms.site_visit'::regclass, 'wms.visit_rule'::regclass, 'wms.visit_rule_step'::regclass) ORDER BY 1, 2
  LOOP
    EXECUTE format('SELECT count(*) FROM %s AS r JOIN "wms"."product" AS p ON p."company_id" = r."company_id" AND p."id" = r.%I WHERE p."unit" = ''visit''%s', fk.tbl, fk.col, CASE WHEN fk.tbl = 'wms.billable_event'::regclass THEN ' AND r."kind" <> ''visit''' ELSE '' END) INTO used;
    IF used > 0 THEN
      RAISE EXCEPTION '% row(s) of % name a product sold per visit through %; give the product another unit, or remove the rows, before the recycling centres'' visits are removed', used, fk.tbl, fk.col;
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
DELETE FROM "wms"."role_grant" WHERE "module_key" IN ('operate.site-visits', 'customers.site-access');
--> statement-breakpoint
UPDATE "wms"."role" SET "description" = 'The scale house''s window at our own sites' WHERE "system" AND "key" = 'site-attendant' AND "description" = 'Recycling-centre check-in and the visit ledger';
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" LIKE 'outbox.%' AND "data"->>'kind' IN ('site-visit-recorded', 'site-visit-voided');
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" IN ('outbox.site-visit-recorded', 'outbox.site-visit-voided') OR "name" LIKE 'outbox.site-visit-recorded.%' OR "name" LIKE 'outbox.site-visit-voided.%';
--> statement-breakpoint
DELETE FROM "wms"."outbox_event" WHERE "kind" IN ('site-visit-recorded', 'site-visit-voided') OR "aggregate_kind" = 'site-visit';
--> statement-breakpoint
DELETE FROM "wms"."billable_event" WHERE "kind" = 'visit';
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_visit_shape";
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_cancel_reason_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_kind_shape";
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_visit_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."billable_event_visit_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP COLUMN "visit_id";
--> statement-breakpoint
ALTER TABLE "wms"."access_credential" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."site_visit" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."site_visit_fraction" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."visit_rule" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."visit_rule_free_fraction" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."visit_rule_step" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "wms"."access_credential" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."site_visit" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."site_visit_fraction" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."visit_rule" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."visit_rule_free_fraction" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."visit_rule_step" CASCADE;
--> statement-breakpoint
DELETE FROM "wms"."price_list_row" AS r USING "wms"."product" AS p WHERE p."company_id" = r."company_id" AND p."id" = r."product_id" AND p."unit" = 'visit';
--> statement-breakpoint
DELETE FROM "wms"."product" WHERE "unit" = 'visit';
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('access_credential', 'site_visit', 'site_visit_fraction', 'visit_rule', 'visit_rule_step', 'visit_rule_free_fraction') OR "parent_table" IN ('access_credential', 'site_visit', 'site_visit_fraction', 'visit_rule', 'visit_rule_step', 'visit_rule_free_fraction');
--> statement-breakpoint
ALTER TABLE "wms"."product" DROP CONSTRAINT "product_unit_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_aggregate_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."product" ADD CONSTRAINT "product_unit_one_of" CHECK ("wms"."product"."unit" in ('pickup', 'month', 'job', 'day', 'item', 'tonne', 'm3'));
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_kind_one_of" CHECK ("wms"."outbox_event"."kind" in ('route-dispatched', 'route-started', 'route-completed', 'route-cancelled', 'route-reassigned', 'route-problem-reported', 'pickup-completed', 'pickup-failed', 'pickup-skipped', 'pickup-problem-reported', 'pickup-corrected', 'unload-recorded', 'command-rejected', 'ticket-opened', 'ticket-completed', 'ticket-rejected', 'invoice-issued', 'settlement-closed', 'application-decided', 'alert-raised', 'ticket-assigned', 'bulky-booking-booked', 'bulky-booking-cancelled', 'ticket-replied', 'weight-reviewed', 'scale-ticket-completed', 'scale-ticket-voided'));
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_aggregate_kind_one_of" CHECK ("wms"."outbox_event"."aggregate_kind" in ('route', 'pickup', 'unload', 'command', 'ticket', 'invoice', 'settlement', 'application', 'alert', 'bulky-booking', 'scale-ticket'));
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_kind_one_of" CHECK ("wms"."billable_event"."kind" in ('pickup', 'ticket', 'manual', 'reversal', 'subscription', 'job', 'hire', 'pickup-exception', 'weight', 'scale-ticket', 'reminder-fee'));
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_cancel_reason_one_of" CHECK ("wms"."billable_event"."cancel_reason" in ('pickup-corrected', 'weight-revised', 'scale-ticket-voided', 'duplicate', 'not-delivered', 'other'));
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_kind_shape" CHECK (case "wms"."billable_event"."kind" when 'pickup' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'ticket' then "wms"."billable_event"."ticket_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'manual' then "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null and "wms"."billable_event"."created_by" is not null when 'reversal' then "wms"."billable_event"."reverses_event_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."net_minor" is not null and "wms"."billable_event"."net_minor" <= 0 when 'subscription' then "wms"."billable_event"."subscription_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'job' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'hire' then "wms"."billable_event"."subscription_id" is not null and "wms"."billable_event"."placement_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'pickup-exception' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'weight' then "wms"."billable_event"."unload_id" is not null and "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'scale-ticket' then "wms"."billable_event"."scale_ticket_line_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'reminder-fee' then "wms"."billable_event"."reminder_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null else false end);
