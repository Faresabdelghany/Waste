-- The settlement statement (#291 C25, #386): a closed Settlement's document
-- for its Service Provider, issued by the worker's consumer of
-- `settlement-closed` once per close and numbered in the company's
-- self-billing series, the settlement's lines and both parties frozen on it.
-- A ledger: drizzle-kit's statements first, then its fence and the revoke.
CREATE TABLE "wms"."settlement_statement" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settlement_id" uuid NOT NULL,
	"source_event_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"issued_on" date NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"currency" text NOT NULL,
	"line_count" integer NOT NULL,
	"net_minor" bigint NOT NULL,
	"closed_by" uuid NOT NULL,
	"parties" jsonb NOT NULL,
	"lines" jsonb NOT NULL,
	CONSTRAINT "settlement_statement_number_key" UNIQUE("company_id","number"),
	CONSTRAINT "settlement_statement_number_positive" CHECK ("wms"."settlement_statement"."number" > 0),
	CONSTRAINT "settlement_statement_period_shape" CHECK ("wms"."settlement_statement"."period_to" >= "wms"."settlement_statement"."period_from"),
	CONSTRAINT "settlement_statement_parties_shape" CHECK (jsonb_typeof("wms"."settlement_statement"."parties" -> 'provider') is not distinct from 'object' and jsonb_typeof("wms"."settlement_statement"."parties" -> 'company') is not distinct from 'object' and jsonb_typeof("wms"."settlement_statement"."parties" -> 'serviceArea') is not distinct from 'object'),
	CONSTRAINT "settlement_statement_lines_shape" CHECK (jsonb_typeof("wms"."settlement_statement"."lines") = 'array' and jsonb_array_length("wms"."settlement_statement"."lines") = "wms"."settlement_statement"."line_count")
);
--> statement-breakpoint
ALTER TABLE "wms"."settlement_statement" ADD CONSTRAINT "settlement_statement_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."settlement_statement" ADD CONSTRAINT "settlement_statement_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."settlement_statement" ADD CONSTRAINT "settlement_statement_settlement_id_fk" FOREIGN KEY ("company_id","project_id","settlement_id") REFERENCES "wms"."settlement"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."settlement_statement" ADD CONSTRAINT "settlement_statement_closed_by_fk" FOREIGN KEY ("company_id","closed_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_statement_source_event_id_idx" ON "wms"."settlement_statement" USING btree ("company_id","source_event_id");--> statement-breakpoint
CREATE INDEX "settlement_statement_settlement_id_idx" ON "wms"."settlement_statement" USING btree ("company_id","settlement_id","id");--> statement-breakpoint
CREATE INDEX "settlement_statement_project_id_idx" ON "wms"."settlement_statement" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "settlement_statement_closed_by_idx" ON "wms"."settlement_statement" USING btree ("company_id","closed_by");
--> statement-breakpoint
ALTER TABLE "wms"."settlement_statement" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "settlement_statement_tenant_fence" ON "wms"."settlement_statement" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."settlement_statement" FROM wms_api;
