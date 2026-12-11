-- Dunning (#291 C17): a project's payment reminder policy and its up to
-- three steps, the ledger of the reminders an overdue invoice was sent, and
-- `reminder-fee`, the Billable Event a reminder's fee is charged as, naming
-- its reminder, priced by the policy and no list row, and the sweep's alone.
-- drizzle-kit's statements first, then each new table's fence, its
-- `updated_at` trigger or, for the reminder ledger, its revoke, and the audit
-- trail of the policy and its steps. The message gains the project key a
-- reminder's reference reads, which its project's index now leads.
CREATE TABLE "wms"."invoice_reminder" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"reminded_on" date NOT NULL,
	"outstanding_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"fee_minor" integer NOT NULL,
	"message_id" uuid NOT NULL,
	CONSTRAINT "invoice_reminder_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "invoice_reminder_invoice_position_key" UNIQUE("company_id","invoice_id","position"),
	CONSTRAINT "invoice_reminder_position_positive" CHECK ("wms"."invoice_reminder"."position" > 0),
	CONSTRAINT "invoice_reminder_outstanding_positive" CHECK ("wms"."invoice_reminder"."outstanding_minor" > 0),
	CONSTRAINT "invoice_reminder_fee_not_negative" CHECK ("wms"."invoice_reminder"."fee_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wms"."dunning_policy" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applies_from" date NOT NULL,
	"fee_product_id" uuid,
	CONSTRAINT "dunning_policy_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "dunning_policy_project_id_key" UNIQUE("company_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "wms"."dunning_step" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"policy_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"days_overdue" integer NOT NULL,
	"template_id" uuid NOT NULL,
	"fee_minor" integer NOT NULL,
	CONSTRAINT "dunning_step_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "dunning_step_policy_position_key" UNIQUE("company_id","policy_id","position"),
	CONSTRAINT "dunning_step_position_range" CHECK ("wms"."dunning_step"."position" between 1 and 3),
	CONSTRAINT "dunning_step_days_overdue_range" CHECK ("wms"."dunning_step"."days_overdue" between 1 and 365),
	CONSTRAINT "dunning_step_fee_minor_range" CHECK ("wms"."dunning_step"."fee_minor" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_row_shape";--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_kind_shape";--> statement-breakpoint
ALTER TABLE "wms"."billable_event" DROP CONSTRAINT "billable_event_origin_shape";--> statement-breakpoint
DROP INDEX "wms"."message_project_id_idx";--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD COLUMN "reminder_id" uuid;--> statement-breakpoint
ALTER TABLE "wms"."invoice_reminder" ADD CONSTRAINT "invoice_reminder_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_reminder" ADD CONSTRAINT "invoice_reminder_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."invoice_reminder" ADD CONSTRAINT "invoice_reminder_invoice_id_fk" FOREIGN KEY ("company_id","project_id","invoice_id") REFERENCES "wms"."invoice"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Moved up by hand: drizzle-kit wrote the message's new key below the reminder's reference to it, and Postgres wants the key first.
ALTER TABLE "wms"."message" ADD CONSTRAINT "message_project_key" UNIQUE("company_id","project_id","id");--> statement-breakpoint
ALTER TABLE "wms"."invoice_reminder" ADD CONSTRAINT "invoice_reminder_message_id_fk" FOREIGN KEY ("company_id","project_id","message_id") REFERENCES "wms"."message"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_policy" ADD CONSTRAINT "dunning_policy_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_policy" ADD CONSTRAINT "dunning_policy_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_policy" ADD CONSTRAINT "dunning_policy_fee_product_id_fk" FOREIGN KEY ("company_id","project_id","fee_product_id") REFERENCES "wms"."product"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_step" ADD CONSTRAINT "dunning_step_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_step" ADD CONSTRAINT "dunning_step_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_step" ADD CONSTRAINT "dunning_step_policy_id_fk" FOREIGN KEY ("company_id","project_id","policy_id") REFERENCES "wms"."dunning_policy"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."dunning_step" ADD CONSTRAINT "dunning_step_template_id_fk" FOREIGN KEY ("company_id","project_id","template_id") REFERENCES "wms"."message_template"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_reminder_message_id_idx" ON "wms"."invoice_reminder" USING btree ("company_id","message_id");--> statement-breakpoint
CREATE INDEX "dunning_policy_fee_product_id_idx" ON "wms"."dunning_policy" USING btree ("company_id","fee_product_id");--> statement-breakpoint
CREATE INDEX "dunning_step_template_id_idx" ON "wms"."dunning_step" USING btree ("company_id","template_id");--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_reminder_id_fk" FOREIGN KEY ("company_id","project_id","reminder_id") REFERENCES "wms"."invoice_reminder"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billable_event_reminder_fee_idx" ON "wms"."billable_event" USING btree ("company_id","reminder_id") WHERE "wms"."billable_event"."reminder_id" is not null;--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_reminder_shape" CHECK (("wms"."billable_event"."kind" = 'reminder-fee') = ("wms"."billable_event"."reminder_id" is not null));--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_kind_one_of" CHECK ("wms"."billable_event"."kind" in ('pickup', 'ticket', 'manual', 'reversal', 'subscription', 'job', 'hire', 'pickup-exception', 'visit', 'weight', 'scale-ticket', 'reminder-fee'));--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_row_shape" CHECK ("wms"."billable_event"."price_list_row_id" is not null or "wms"."billable_event"."block_reason" is not null or "wms"."billable_event"."kind" in ('manual', 'reversal', 'reminder-fee'));--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_kind_shape" CHECK (case "wms"."billable_event"."kind" when 'pickup' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'ticket' then "wms"."billable_event"."ticket_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'manual' then "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null and "wms"."billable_event"."created_by" is not null when 'reversal' then "wms"."billable_event"."reverses_event_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."net_minor" is not null and "wms"."billable_event"."net_minor" <= 0 when 'subscription' then "wms"."billable_event"."subscription_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'job' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'hire' then "wms"."billable_event"."subscription_id" is not null and "wms"."billable_event"."placement_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'pickup-exception' then "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'visit' then "wms"."billable_event"."visit_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'weight' then "wms"."billable_event"."unload_id" is not null and "wms"."billable_event"."pickup_id" is not null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'scale-ticket' then "wms"."billable_event"."scale_ticket_line_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null when 'reminder-fee' then "wms"."billable_event"."reminder_id" is not null and "wms"."billable_event"."pickup_id" is null and "wms"."billable_event"."ticket_id" is null and "wms"."billable_event"."reverses_event_id" is null else false end);--> statement-breakpoint
ALTER TABLE "wms"."billable_event" ADD CONSTRAINT "billable_event_origin_shape" CHECK (case when "wms"."billable_event"."kind" in ('subscription', 'hire', 'reminder-fee') then "wms"."billable_event"."created_by" is null and "wms"."billable_event"."source_event_id" is null else ("wms"."billable_event"."created_by" is null) = ("wms"."billable_event"."source_event_id" is not null) end);
--> statement-breakpoint
ALTER TABLE "wms"."invoice_reminder" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "invoice_reminder_tenant_fence" ON "wms"."invoice_reminder" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."invoice_reminder" FROM wms_api;
--> statement-breakpoint
ALTER TABLE "wms"."dunning_policy" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dunning_policy_tenant_fence" ON "wms"."dunning_policy" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "dunning_policy_touch_updated_at" BEFORE UPDATE ON "wms"."dunning_policy" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "dunning_policy_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."dunning_policy" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('project', 'project_id');
--> statement-breakpoint
ALTER TABLE "wms"."dunning_step" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "dunning_step_tenant_fence" ON "wms"."dunning_step" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "dunning_step_touch_updated_at" BEFORE UPDATE ON "wms"."dunning_step" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "dunning_step_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."dunning_step" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('dunning_policy', 'policy_id');
