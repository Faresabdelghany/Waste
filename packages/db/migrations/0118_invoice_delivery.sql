-- Invoice delivery (#291 C16): the `invoice_delivery` ledger, one row each
-- time an issued document was e-mailed to its payer, naming the message of
-- the delivery log it was queued as (so `message` gains its project key, which
-- leads with the project and takes the place of its project index); and the
-- notification rules' two billing notices, `invoice-issued` and
-- `credit-note-issued`, in the event's check.
CREATE TABLE "wms"."invoice_delivery" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"trigger" text NOT NULL,
	"source_event_id" uuid,
	"requested_by" uuid,
	"message_id" uuid,
	"reason" text,
	CONSTRAINT "invoice_delivery_trigger_one_of" CHECK ("wms"."invoice_delivery"."trigger" in ('issued', 'resend')),
	CONSTRAINT "invoice_delivery_message_shape" CHECK (("wms"."invoice_delivery"."message_id" is null) = ("wms"."invoice_delivery"."reason" is not null)),
	CONSTRAINT "invoice_delivery_trigger_shape" CHECK (("wms"."invoice_delivery"."trigger" = 'issued') = ("wms"."invoice_delivery"."source_event_id" is not null) and ("wms"."invoice_delivery"."trigger" = 'resend') = ("wms"."invoice_delivery"."requested_by" is not null))
);
--> statement-breakpoint
ALTER TABLE "wms"."notification_rule" DROP CONSTRAINT "notification_rule_event_one_of";--> statement-breakpoint
DROP INDEX "wms"."message_project_id_idx";--> statement-breakpoint
-- The message gains its project key before the delivery's reference to it: drizzle-kit writes a created table's keys before an altered table's unique constraint, and Postgres wants the key first.
ALTER TABLE "wms"."message" ADD CONSTRAINT "message_project_key" UNIQUE("company_id","project_id","id");--> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ADD CONSTRAINT "invoice_delivery_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ADD CONSTRAINT "invoice_delivery_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ADD CONSTRAINT "invoice_delivery_invoice_id_fk" FOREIGN KEY ("company_id","project_id","invoice_id") REFERENCES "wms"."invoice"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ADD CONSTRAINT "invoice_delivery_message_id_fk" FOREIGN KEY ("company_id","project_id","message_id") REFERENCES "wms"."message"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ADD CONSTRAINT "invoice_delivery_requested_by_fk" FOREIGN KEY ("company_id","requested_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_delivery_invoice_id_idx" ON "wms"."invoice_delivery" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_delivery_message_id_idx" ON "wms"."invoice_delivery" USING btree ("company_id","message_id");--> statement-breakpoint
CREATE INDEX "invoice_delivery_requested_by_idx" ON "wms"."invoice_delivery" USING btree ("company_id","requested_by");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_delivery_source_event_id_idx" ON "wms"."invoice_delivery" USING btree ("company_id","source_event_id") WHERE "wms"."invoice_delivery"."source_event_id" is not null;--> statement-breakpoint
ALTER TABLE "wms"."notification_rule" ADD CONSTRAINT "notification_rule_event_one_of" CHECK ("wms"."notification_rule"."event" in ('bulky-booking-booked', 'bulky-booking-cancelled', 'bulky-booking-collected', 'bulky-booking-not-collected', 'collection-reminder', 'ticket-replied', 'ticket-completed', 'route-cancelled', 'route-late', 'invoice-issued', 'credit-note-issued')); --> statement-breakpoint
ALTER TABLE "wms"."invoice_delivery" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "invoice_delivery_tenant_fence" ON "wms"."invoice_delivery" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."invoice_delivery" FROM wms_api;
