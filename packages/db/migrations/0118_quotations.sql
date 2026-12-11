-- The sales pipeline (M9 of #293, #397): leads, their activities (a ledger),
-- quotations and their lines. The number 0118 is provisional: it is
-- regenerated when the branch lands (migrations/README.md).
CREATE TABLE "wms"."lead" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"registration_number" text,
	"email" text,
	"phone" text,
	"billing_address" text,
	"source" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"customer_id" uuid,
	"notes" text,
	"lost_reason" text,
	CONSTRAINT "lead_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "lead_number_key" UNIQUE("company_id","number"),
	CONSTRAINT "lead_kind_one_of" CHECK ("wms"."lead"."kind" in ('person', 'organisation')),
	CONSTRAINT "lead_source_one_of" CHECK ("wms"."lead"."source" in ('phone', 'email', 'web-form', 'referral', 'tender', 'walk-in', 'other')),
	CONSTRAINT "lead_status_one_of" CHECK ("wms"."lead"."status" in ('open', 'qualified', 'won', 'lost')),
	CONSTRAINT "lead_email_lowercase" CHECK ("wms"."lead"."email" = lower("wms"."lead"."email")),
	CONSTRAINT "lead_name_given" CHECK (length(btrim("wms"."lead"."name")) > 0),
	CONSTRAINT "lead_lost_shape" CHECK (("wms"."lead"."status" = 'lost') = ("wms"."lead"."lost_reason" is not null)),
	CONSTRAINT "lead_won_shape" CHECK ("wms"."lead"."status" <> 'won' or "wms"."lead"."customer_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "wms"."lead_activity" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lead_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"summary" text NOT NULL,
	"recorded_by" uuid NOT NULL,
	CONSTRAINT "lead_activity_kind_one_of" CHECK ("wms"."lead_activity"."kind" in ('call', 'email', 'meeting', 'site-visit', 'note')),
	CONSTRAINT "lead_activity_summary_given" CHECK (length(btrim("wms"."lead_activity"."summary")) > 0)
);
--> statement-breakpoint
CREATE TABLE "wms"."quotation" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"lead_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"currency" text NOT NULL,
	"price_list_id" uuid,
	"billing_cadence" text NOT NULL,
	"service_starts_on" date,
	"offered_from" date,
	"offered_to" date,
	"notes" text,
	"sent_at" timestamp with time zone,
	"sent_by" uuid,
	"sent_to" text,
	"message_id" uuid,
	"accepted_by" text,
	"accepted_on" date,
	"acceptance_channel" text,
	"acceptance_recorded_by" uuid,
	"customer_id" uuid,
	"agreement_id" uuid,
	"closed_reason" text,
	CONSTRAINT "quotation_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "quotation_number_key" UNIQUE("company_id","number"),
	CONSTRAINT "quotation_status_one_of" CHECK ("wms"."quotation"."status" in ('draft', 'sent', 'accepted', 'declined', 'withdrawn')),
	CONSTRAINT "quotation_billing_cadence_one_of" CHECK ("wms"."quotation"."billing_cadence" in ('monthly', 'quarterly', 'annual', 'manual')),
	CONSTRAINT "quotation_acceptance_channel_one_of" CHECK ("wms"."quotation"."acceptance_channel" in ('signed-copy', 'email', 'phone', 'counter')),
	CONSTRAINT "quotation_offer_shape" CHECK ("wms"."quotation"."offered_from" is null or "wms"."quotation"."offered_to" is null or "wms"."quotation"."offered_to" > "wms"."quotation"."offered_from"),
	CONSTRAINT "quotation_sent_shape" CHECK (case "wms"."quotation"."status" when 'draft' then "wms"."quotation"."sent_at" is null and "wms"."quotation"."sent_by" is null and "wms"."quotation"."offered_from" is null when 'withdrawn' then ("wms"."quotation"."sent_at" is null) = ("wms"."quotation"."offered_from" is null) else "wms"."quotation"."sent_at" is not null and "wms"."quotation"."sent_by" is not null and "wms"."quotation"."offered_from" is not null and "wms"."quotation"."offered_to" is not null and "wms"."quotation"."service_starts_on" is not null end),
	CONSTRAINT "quotation_acceptance_shape" CHECK (("wms"."quotation"."status" = 'accepted') = ("wms"."quotation"."accepted_by" is not null and "wms"."quotation"."accepted_on" is not null and "wms"."quotation"."acceptance_channel" is not null and "wms"."quotation"."acceptance_recorded_by" is not null and "wms"."quotation"."customer_id" is not null and "wms"."quotation"."agreement_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "wms"."quotation_line" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"quotation_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"property_id" uuid,
	"shared_collection_point_id" uuid,
	"note" text,
	"unit_price_minor" integer,
	"net_minor" integer,
	"vat_percent" integer,
	"vat_minor" integer,
	"block_reason" text,
	"price_list_id" uuid,
	"priced_on" date NOT NULL,
	"planning_area_id" uuid,
	"price_list_row_id" uuid,
	"matched" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "quotation_line_quotation_id_position_key" UNIQUE("company_id","quotation_id","position"),
	CONSTRAINT "quotation_line_block_reason_one_of" CHECK ("wms"."quotation_line"."block_reason" in ('no-subscription', 'agreement-draft', 'no-price-list', 'no-price-row', 'no-product', 'no-vat-rate', 'amount-too-large')),
	CONSTRAINT "quotation_line_position_positive" CHECK ("wms"."quotation_line"."position" > 0),
	CONSTRAINT "quotation_line_quantity_positive" CHECK ("wms"."quotation_line"."quantity" > 0),
	CONSTRAINT "quotation_line_place_exactly_one" CHECK (("wms"."quotation_line"."property_id" is not null)::int + ("wms"."quotation_line"."shared_collection_point_id" is not null)::int = 1),
	CONSTRAINT "quotation_line_priced_shape" CHECK (case when "wms"."quotation_line"."block_reason" is null then "wms"."quotation_line"."unit_price_minor" is not null and "wms"."quotation_line"."net_minor" is not null and "wms"."quotation_line"."vat_percent" is not null and "wms"."quotation_line"."vat_minor" is not null and "wms"."quotation_line"."price_list_row_id" is not null else "wms"."quotation_line"."unit_price_minor" is null and "wms"."quotation_line"."net_minor" is null and "wms"."quotation_line"."vat_percent" is null and "wms"."quotation_line"."vat_minor" is null and "wms"."quotation_line"."price_list_row_id" is null end)
);
--> statement-breakpoint
ALTER TABLE "wms"."lead" ADD CONSTRAINT "lead_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead" ADD CONSTRAINT "lead_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead" ADD CONSTRAINT "lead_customer_id_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "wms"."customer"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" ADD CONSTRAINT "lead_activity_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" ADD CONSTRAINT "lead_activity_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" ADD CONSTRAINT "lead_activity_lead_id_fk" FOREIGN KEY ("company_id","project_id","lead_id") REFERENCES "wms"."lead"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" ADD CONSTRAINT "lead_activity_recorded_by_fk" FOREIGN KEY ("company_id","recorded_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_lead_id_fk" FOREIGN KEY ("company_id","project_id","lead_id") REFERENCES "wms"."lead"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_price_list_id_fk" FOREIGN KEY ("company_id","project_id","price_list_id") REFERENCES "wms"."price_list"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_sent_by_fk" FOREIGN KEY ("company_id","sent_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_acceptance_recorded_by_fk" FOREIGN KEY ("company_id","acceptance_recorded_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_customer_id_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "wms"."customer"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation" ADD CONSTRAINT "quotation_agreement_id_fk" FOREIGN KEY ("company_id","project_id","agreement_id") REFERENCES "wms"."agreement"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_quotation_id_fk" FOREIGN KEY ("company_id","project_id","quotation_id") REFERENCES "wms"."quotation"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_product_id_fk" FOREIGN KEY ("company_id","project_id","product_id") REFERENCES "wms"."product"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_property_id_fk" FOREIGN KEY ("company_id","project_id","property_id") REFERENCES "wms"."property"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_shared_collection_point_id_fk" FOREIGN KEY ("company_id","project_id","shared_collection_point_id") REFERENCES "wms"."shared_collection_point"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_price_list_id_fk" FOREIGN KEY ("company_id","project_id","price_list_id") REFERENCES "wms"."price_list"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_planning_area_id_fk" FOREIGN KEY ("company_id","project_id","planning_area_id") REFERENCES "wms"."planning_area"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ADD CONSTRAINT "quotation_line_price_list_row_id_fk" FOREIGN KEY ("company_id","project_id","price_list_row_id") REFERENCES "wms"."price_list_row"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_project_id_idx" ON "wms"."lead" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "lead_customer_id_idx" ON "wms"."lead" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "lead_activity_lead_id_idx" ON "wms"."lead_activity" USING btree ("company_id","lead_id","id");--> statement-breakpoint
CREATE INDEX "lead_activity_project_id_idx" ON "wms"."lead_activity" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "lead_activity_recorded_by_idx" ON "wms"."lead_activity" USING btree ("company_id","recorded_by");--> statement-breakpoint
CREATE INDEX "quotation_project_id_idx" ON "wms"."quotation" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "quotation_lead_id_idx" ON "wms"."quotation" USING btree ("company_id","lead_id");--> statement-breakpoint
CREATE INDEX "quotation_price_list_id_idx" ON "wms"."quotation" USING btree ("company_id","price_list_id");--> statement-breakpoint
CREATE INDEX "quotation_customer_id_idx" ON "wms"."quotation" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "quotation_agreement_id_idx" ON "wms"."quotation" USING btree ("company_id","agreement_id");--> statement-breakpoint
CREATE INDEX "quotation_message_id_idx" ON "wms"."quotation" USING btree ("company_id","message_id");--> statement-breakpoint
CREATE INDEX "quotation_line_product_id_idx" ON "wms"."quotation_line" USING btree ("company_id","product_id");--> statement-breakpoint
CREATE INDEX "quotation_line_property_id_idx" ON "wms"."quotation_line" USING btree ("company_id","property_id");--> statement-breakpoint
CREATE INDEX "quotation_line_shared_collection_point_id_idx" ON "wms"."quotation_line" USING btree ("company_id","shared_collection_point_id");--> statement-breakpoint
CREATE INDEX "quotation_line_price_list_id_idx" ON "wms"."quotation_line" USING btree ("company_id","price_list_id");--> statement-breakpoint
CREATE INDEX "quotation_line_planning_area_id_idx" ON "wms"."quotation_line" USING btree ("company_id","planning_area_id");--> statement-breakpoint
CREATE INDEX "quotation_line_price_list_row_id_idx" ON "wms"."quotation_line" USING btree ("company_id","price_list_row_id");
--> statement-breakpoint
ALTER TABLE "wms"."lead" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "lead_tenant_fence" ON "wms"."lead" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "lead_touch_updated_at" BEFORE UPDATE ON "wms"."lead" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
ALTER TABLE "wms"."lead_activity" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "lead_activity_tenant_fence" ON "wms"."lead_activity" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."lead_activity" FROM wms_api;
--> statement-breakpoint
ALTER TABLE "wms"."quotation" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "quotation_tenant_fence" ON "wms"."quotation" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "quotation_touch_updated_at" BEFORE UPDATE ON "wms"."quotation" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
ALTER TABLE "wms"."quotation_line" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "quotation_line_tenant_fence" ON "wms"."quotation_line" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "quotation_line_touch_updated_at" BEFORE UPDATE ON "wms"."quotation_line" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "lead_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."lead" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '');
--> statement-breakpoint
CREATE TRIGGER "quotation_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."quotation" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '');
--> statement-breakpoint
CREATE TRIGGER "quotation_line_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."quotation_line" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('quotation', 'quotation_id');
