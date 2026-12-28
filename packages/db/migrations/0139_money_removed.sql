-- Money removed (2026-12-28): the product no longer charges, invoices or
-- settles anything, so everything that held a price or an amount goes: the
-- Price Lists and their rows, the Billable Events, the Billing Runs, the
-- Invoices with their lines, deliveries and reminders, the Payments, their
-- allocations and the Refunds, the dunning policy and its steps, the product
-- a ticket kind is charged at, the pickup-exception charging rules, and the
-- Service Providers' prices, Settlements and statements. With them go the
-- columns that served only those: a company's invoice counter, VAT number,
-- bank details and FIK creditor number, a project's currency, payment terms,
-- payment reference scheme and hold for review, a customer's payment terms, an
-- agreement's price list, a ticket's charge product, a scale ticket line's
-- product and volume, and an outbound load's two costs.
--
-- The owner's decision is that what the feature held is deleted with it:
-- nothing is refused, invoiced history included. The grants on `commercial.*`
-- and `configure.finance` go, the outbox events `invoice-issued` and
-- `settlement-closed` with their jobs, the queues of the billing run, the
-- dunning sweep and the finance and invoice-delivery consumers with every job
-- and dead letter on them, and the audit trail of the dropped tables. The
-- service areas, their assignments and the weight reviews stay as they are.
-- The product itself stays until `0141_agreements_removed`, which reads a
-- subscription's emptying frequency from it.
--
-- drizzle-kit's statements are reordered: the keys, indexes, checks and
-- columns leave before the tables drop, since `DROP TABLE … CASCADE` would
-- take the foreign keys first and their explicit drops would then fail; a
-- project key leaves after the tables that referenced it. The company's
-- audit trigger is replaced, since it named the invoice counter among the
-- columns whose moves are no history.
DELETE FROM "wms"."role_grant" WHERE "module_key" LIKE 'commercial.%' OR "module_key" = 'configure.finance';
--> statement-breakpoint
DELETE FROM "pgboss"."job" AS j USING "wms"."outbox_event" AS o WHERE j."name" LIKE 'outbox.%' AND j."data"->>'id' = o."id"::text AND o."kind" IN ('invoice-issued', 'settlement-closed');
--> statement-breakpoint
DELETE FROM "wms"."outbox_event" WHERE "kind" IN ('invoice-issued', 'settlement-closed');
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" = 'outbox.dead' AND "source_name" ~ '^outbox\..+\.(finance|invoice-delivery)$';
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" IN ('finance.run-billing', 'finance.dunning') OR "name" ~ '^outbox\..+\.(finance|invoice-delivery)$';
--> statement-breakpoint
ALTER TABLE "wms"."agreement" DROP CONSTRAINT "agreement_price_list_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_charge_product_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket_line" DROP CONSTRAINT "scale_ticket_line_product_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."agreement_price_list_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."ticket_charge_product_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."scale_ticket_line_product_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP CONSTRAINT "company_vat_number_shape";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP CONSTRAINT "company_bank_iban_shape";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP CONSTRAINT "company_bank_bic_shape";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP CONSTRAINT "company_fik_creditor_number_shape";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_payment_reference_scheme_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_payment_terms_range";
--> statement-breakpoint
ALTER TABLE "wms"."customer" DROP CONSTRAINT "customer_payment_terms_range";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_aggregate_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_charge_shape";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket_line" DROP CONSTRAINT "scale_ticket_line_volume_litres_positive";
--> statement-breakpoint
ALTER TABLE "wms"."outbound_load" DROP CONSTRAINT "outbound_load_costs_not_negative";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP COLUMN "next_invoice_number";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP COLUMN "vat_number";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP COLUMN "bank_iban";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP COLUMN "bank_bic";
--> statement-breakpoint
ALTER TABLE "wms"."company" DROP COLUMN "fik_creditor_number";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "currency";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "payment_terms_days";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "payment_reference_scheme";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "hold_for_review";
--> statement-breakpoint
ALTER TABLE "wms"."customer" DROP COLUMN "payment_terms_days";
--> statement-breakpoint
ALTER TABLE "wms"."agreement" DROP COLUMN "price_list_id";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP COLUMN "charge_product_id";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket_line" DROP COLUMN "product_id";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket_line" DROP COLUMN "volume_litres";
--> statement-breakpoint
ALTER TABLE "wms"."outbound_load" DROP COLUMN "haul_cost_minor";
--> statement-breakpoint
ALTER TABLE "wms"."outbound_load" DROP COLUMN "disposal_cost_minor";
--> statement-breakpoint
DROP TABLE "wms"."billable_event" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."billing_run" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."billing_run_exclusion" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."invoice" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."invoice_line" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."invoice_reminder" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."payment" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."payment_allocation" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."price_list" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."price_list_row" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."refund" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."refund_bank_line" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."service_provider_price" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."settlement" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."settlement_event" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."settlement_line" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."settlement_statement" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."ticket_kind_product" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."pickup_exception_rule" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."pickup_exception_rule_step" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."dunning_policy" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."dunning_step" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."invoice_delivery" CASCADE;
--> statement-breakpoint
ALTER TABLE "wms"."service_area_assignment" DROP CONSTRAINT "service_area_assignment_project_key";
--> statement-breakpoint
ALTER TABLE "wms"."scale_ticket_line" DROP CONSTRAINT "scale_ticket_line_project_key";
--> statement-breakpoint
DROP TRIGGER "company_audit_trail" ON "wms"."company";
--> statement-breakpoint
CREATE TRIGGER "company_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."company" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '', 'next_route_number', 'next_ticket_number', 'next_scale_ticket_number');
--> statement-breakpoint
CREATE INDEX "service_area_assignment_project_id_idx" ON "wms"."service_area_assignment" USING btree ("company_id","project_id");
--> statement-breakpoint
CREATE INDEX "service_area_assignment_service_area_id_idx" ON "wms"."service_area_assignment" USING btree ("company_id","service_area_id");
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_kind_one_of" CHECK ("wms"."outbox_event"."kind" in ('route-dispatched', 'route-started', 'route-completed', 'route-cancelled', 'route-reassigned', 'route-problem-reported', 'pickup-completed', 'pickup-failed', 'pickup-skipped', 'pickup-problem-reported', 'pickup-corrected', 'unload-recorded', 'command-rejected', 'ticket-opened', 'ticket-completed', 'ticket-rejected', 'application-decided', 'alert-raised', 'ticket-assigned', 'bulky-booking-booked', 'bulky-booking-cancelled', 'ticket-replied', 'weight-reviewed', 'scale-ticket-completed', 'scale-ticket-voided'));
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_aggregate_kind_one_of" CHECK ("wms"."outbox_event"."aggregate_kind" in ('route', 'pickup', 'unload', 'command', 'ticket', 'application', 'alert', 'bulky-booking', 'scale-ticket'));
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('billable_event', 'billing_run', 'billing_run_exclusion', 'dunning_policy', 'dunning_step', 'invoice', 'invoice_delivery', 'invoice_line', 'invoice_reminder', 'payment', 'payment_allocation', 'pickup_exception_rule', 'pickup_exception_rule_step', 'price_list', 'price_list_row', 'refund', 'refund_bank_line', 'service_provider_price', 'settlement', 'settlement_event', 'settlement_line', 'settlement_statement', 'ticket_kind_product') OR "parent_table" IN ('billable_event', 'billing_run', 'billing_run_exclusion', 'dunning_policy', 'dunning_step', 'invoice', 'invoice_delivery', 'invoice_line', 'invoice_reminder', 'payment', 'payment_allocation', 'pickup_exception_rule', 'pickup_exception_rule_step', 'price_list', 'price_list_row', 'refund', 'refund_bank_line', 'service_provider_price', 'settlement', 'settlement_event', 'settlement_line', 'settlement_statement', 'ticket_kind_product');
