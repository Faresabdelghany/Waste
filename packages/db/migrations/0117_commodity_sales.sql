-- Commodity sales, part a (M25 of #293, #413): a sorting facility's Grades,
-- the Bales it presses from its sorted stock and the Sales Contracts that sell
-- a grade to a Customer, with their effective-dated prices. drizzle-kit's
-- statements first; then each table's tenant fence, its updated_at trigger and
-- its audit trail (a price's history is its contract's), and the two
-- exclusion constraints: a contract's number holds one period at a time, like
-- an Agreement's, and a contract's prices never overlap (ADR-0005).
CREATE TABLE "wms"."bale" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"unloading_station_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"net_kg" integer NOT NULL,
	"baled_at" timestamp with time zone NOT NULL,
	"location" text,
	"note" text,
	"status" text NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	CONSTRAINT "bale_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "bale_number_key" UNIQUE("company_id","number"),
	CONSTRAINT "bale_number_positive" CHECK ("wms"."bale"."number" > 0),
	CONSTRAINT "bale_net_kg_positive" CHECK ("wms"."bale"."net_kg" > 0),
	CONSTRAINT "bale_status_one_of" CHECK ("wms"."bale"."status" in ('in-stock', 'voided')),
	CONSTRAINT "bale_void_shape" CHECK (("wms"."bale"."status" = 'voided') = ("wms"."bale"."voided_at" is not null) and ("wms"."bale"."voided_at" is null) = ("wms"."bale"."void_reason" is null))
);
--> statement-breakpoint
CREATE TABLE "wms"."commodity_grade" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"waste_fraction_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "commodity_grade_code_key" UNIQUE("company_id","code"),
	CONSTRAINT "commodity_grade_name_key" UNIQUE("company_id","name"),
	CONSTRAINT "commodity_grade_tenant_key" UNIQUE("company_id","id"),
	CONSTRAINT "commodity_grade_code_lowercase" CHECK ("wms"."commodity_grade"."code" = lower("wms"."commodity_grade"."code")),
	CONSTRAINT "commodity_grade_status_one_of" CHECK ("wms"."commodity_grade"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "wms"."sales_contract" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"number" integer NOT NULL,
	"customer_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"quantity_kg" integer NOT NULL,
	"reference" text,
	"terms" text,
	"status" text NOT NULL,
	"cancel_reason" text,
	CONSTRAINT "sales_contract_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "sales_contract_validity" CHECK ("wms"."sales_contract"."valid_to" is null or "wms"."sales_contract"."valid_to" > "wms"."sales_contract"."valid_from"),
	CONSTRAINT "sales_contract_number_positive" CHECK ("wms"."sales_contract"."number" > 0),
	CONSTRAINT "sales_contract_quantity_kg_positive" CHECK ("wms"."sales_contract"."quantity_kg" > 0),
	CONSTRAINT "sales_contract_status_one_of" CHECK ("wms"."sales_contract"."status" in ('open', 'cancelled')),
	CONSTRAINT "sales_contract_cancel_shape" CHECK (("wms"."sales_contract"."status" = 'cancelled') = ("wms"."sales_contract"."cancel_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "wms"."sales_contract_price" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"sales_contract_id" uuid NOT NULL,
	"price_per_tonne_minor" integer NOT NULL,
	CONSTRAINT "sales_contract_price_validity" CHECK ("wms"."sales_contract_price"."valid_to" is null or "wms"."sales_contract_price"."valid_to" > "wms"."sales_contract_price"."valid_from"),
	CONSTRAINT "sales_contract_price_price_not_negative" CHECK ("wms"."sales_contract_price"."price_per_tonne_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "wms"."bale" ADD CONSTRAINT "bale_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."bale" ADD CONSTRAINT "bale_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."bale" ADD CONSTRAINT "bale_unloading_station_id_fk" FOREIGN KEY ("company_id","unloading_station_id") REFERENCES "wms"."unloading_station"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."bale" ADD CONSTRAINT "bale_grade_id_fk" FOREIGN KEY ("company_id","grade_id") REFERENCES "wms"."commodity_grade"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."commodity_grade" ADD CONSTRAINT "commodity_grade_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."commodity_grade" ADD CONSTRAINT "commodity_grade_waste_fraction_id_fk" FOREIGN KEY ("company_id","waste_fraction_id") REFERENCES "wms"."waste_fraction"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ADD CONSTRAINT "sales_contract_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ADD CONSTRAINT "sales_contract_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ADD CONSTRAINT "sales_contract_customer_id_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "wms"."customer"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ADD CONSTRAINT "sales_contract_grade_id_fk" FOREIGN KEY ("company_id","grade_id") REFERENCES "wms"."commodity_grade"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract_price" ADD CONSTRAINT "sales_contract_price_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract_price" ADD CONSTRAINT "sales_contract_price_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."sales_contract_price" ADD CONSTRAINT "sales_contract_price_sales_contract_id_fk" FOREIGN KEY ("company_id","project_id","sales_contract_id") REFERENCES "wms"."sales_contract"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bale_station_idx" ON "wms"."bale" USING btree ("company_id","unloading_station_id","grade_id");--> statement-breakpoint
CREATE INDEX "bale_grade_id_idx" ON "wms"."bale" USING btree ("company_id","grade_id");--> statement-breakpoint
CREATE INDEX "commodity_grade_waste_fraction_id_idx" ON "wms"."commodity_grade" USING btree ("company_id","waste_fraction_id");--> statement-breakpoint
CREATE INDEX "sales_contract_number_idx" ON "wms"."sales_contract" USING btree ("company_id","number");--> statement-breakpoint
CREATE INDEX "sales_contract_customer_id_idx" ON "wms"."sales_contract" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "sales_contract_grade_id_idx" ON "wms"."sales_contract" USING btree ("company_id","grade_id");--> statement-breakpoint
CREATE INDEX "sales_contract_price_sales_contract_id_idx" ON "wms"."sales_contract_price" USING btree ("company_id","sales_contract_id");
--> statement-breakpoint
ALTER TABLE "wms"."commodity_grade" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "commodity_grade_tenant_fence" ON "wms"."commodity_grade" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "commodity_grade_touch_updated_at" BEFORE UPDATE ON "wms"."commodity_grade" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "commodity_grade_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."commodity_grade" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '');
--> statement-breakpoint
ALTER TABLE "wms"."bale" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "bale_tenant_fence" ON "wms"."bale" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "bale_touch_updated_at" BEFORE UPDATE ON "wms"."bale" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "bale_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."bale" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '');
--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_contract_tenant_fence" ON "wms"."sales_contract" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
ALTER TABLE "wms"."sales_contract" ADD CONSTRAINT "sales_contract_no_overlap" EXCLUDE USING gist ("company_id" WITH =, "number" WITH =, daterange("valid_from", "valid_to", '[)') WITH &&);
--> statement-breakpoint
CREATE TRIGGER "sales_contract_touch_updated_at" BEFORE UPDATE ON "wms"."sales_contract" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "sales_contract_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."sales_contract" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('', '');
--> statement-breakpoint
ALTER TABLE "wms"."sales_contract_price" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_contract_price_tenant_fence" ON "wms"."sales_contract_price" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
ALTER TABLE "wms"."sales_contract_price" ADD CONSTRAINT "sales_contract_price_no_overlap" EXCLUDE USING gist ("company_id" WITH =, "sales_contract_id" WITH =, daterange("valid_from", "valid_to", '[)') WITH &&);
--> statement-breakpoint
CREATE TRIGGER "sales_contract_price_touch_updated_at" BEFORE UPDATE ON "wms"."sales_contract_price" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "sales_contract_price_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."sales_contract_price" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('sales_contract', 'sales_contract_id');
