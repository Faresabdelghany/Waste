CREATE TABLE "wms"."refund" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer,
	"customer_id" uuid,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"refunded_on" date NOT NULL,
	"payment_id" uuid,
	"credit_note_id" uuid,
	"reason" text NOT NULL,
	"note" text,
	"payee_name" text,
	"payee_account" text,
	"reverses_refund_id" uuid,
	"recorded_by" uuid,
	CONSTRAINT "refund_project_key" UNIQUE("company_id","project_id","id"),
	CONSTRAINT "refund_number_key" UNIQUE("company_id","number"),
	CONSTRAINT "refund_reason_one_of" CHECK ("wms"."refund"."reason" in ('overpaid', 'credited', 'paid-twice', 'account-closed', 'other')),
	CONSTRAINT "refund_source_exactly_one" CHECK (("wms"."refund"."payment_id" is not null)::int + ("wms"."refund"."credit_note_id" is not null)::int = 1),
	CONSTRAINT "refund_amount_shape" CHECK ("wms"."refund"."amount_minor" <> 0 and ("wms"."refund"."amount_minor" < 0) = ("wms"."refund"."reverses_refund_id" is not null) and "wms"."refund"."reverses_refund_id" <> "wms"."refund"."id"),
	CONSTRAINT "refund_number_shape" CHECK (("wms"."refund"."number" is null) = ("wms"."refund"."reverses_refund_id" is not null) and ("wms"."refund"."number" is null or "wms"."refund"."number" > 0)),
	CONSTRAINT "refund_payee_account_shape" CHECK ("wms"."refund"."payee_account" is null or "wms"."refund"."payee_account" ~ '^([A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}|[0-9]{4}-[0-9]{1,10})$')
);
--> statement-breakpoint
CREATE TABLE "wms"."refund_bank_line" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refund_id" uuid NOT NULL,
	"booked_on" date NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"reference" text,
	"line_text" text,
	"bank_line_key" text NOT NULL,
	"recorded_by" uuid,
	CONSTRAINT "refund_bank_line_amount_outgoing" CHECK ("wms"."refund_bank_line"."amount_minor" < 0)
);
--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_customer_id_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "wms"."customer"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_payment_id_fk" FOREIGN KEY ("company_id","project_id","payment_id") REFERENCES "wms"."payment"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_credit_note_id_fk" FOREIGN KEY ("company_id","project_id","credit_note_id") REFERENCES "wms"."invoice"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_reverses_refund_id_fk" FOREIGN KEY ("company_id","project_id","reverses_refund_id") REFERENCES "wms"."refund"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund" ADD CONSTRAINT "refund_recorded_by_fk" FOREIGN KEY ("company_id","recorded_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund_bank_line" ADD CONSTRAINT "refund_bank_line_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund_bank_line" ADD CONSTRAINT "refund_bank_line_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund_bank_line" ADD CONSTRAINT "refund_bank_line_refund_id_fk" FOREIGN KEY ("company_id","project_id","refund_id") REFERENCES "wms"."refund"("company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."refund_bank_line" ADD CONSTRAINT "refund_bank_line_recorded_by_fk" FOREIGN KEY ("company_id","recorded_by") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "refund_reverses_refund_id_idx" ON "wms"."refund" USING btree ("company_id","reverses_refund_id") WHERE "wms"."refund"."reverses_refund_id" is not null;--> statement-breakpoint
CREATE INDEX "refund_customer_id_idx" ON "wms"."refund" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "refund_payment_id_idx" ON "wms"."refund" USING btree ("company_id","payment_id");--> statement-breakpoint
CREATE INDEX "refund_credit_note_id_idx" ON "wms"."refund" USING btree ("company_id","credit_note_id");--> statement-breakpoint
CREATE INDEX "refund_project_id_refunded_on_idx" ON "wms"."refund" USING btree ("company_id","project_id","refunded_on");--> statement-breakpoint
CREATE INDEX "refund_recorded_by_idx" ON "wms"."refund" USING btree ("company_id","recorded_by");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_bank_line_bank_line_key_idx" ON "wms"."refund_bank_line" USING btree ("company_id","bank_line_key");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_bank_line_refund_id_idx" ON "wms"."refund_bank_line" USING btree ("company_id","refund_id");--> statement-breakpoint
CREATE INDEX "refund_bank_line_recorded_by_idx" ON "wms"."refund_bank_line" USING btree ("company_id","recorded_by");--> statement-breakpoint
-- Hand-written from here on (migrations/README.md, #429): the refund
-- ledgers' tenant fences and revokes. Both are ledgers — a refund as the
-- office recorded it and undone by a row of its own, the bank line that paid
-- one out as the bank gave it — so the API role appends and never rewrites,
-- and neither carries an audit trigger (a ledger's rows are its own history).
ALTER TABLE "wms"."refund" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "refund_tenant_fence" ON "wms"."refund" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."refund" FROM wms_api;--> statement-breakpoint
ALTER TABLE "wms"."refund_bank_line" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "refund_bank_line_tenant_fence" ON "wms"."refund_bank_line" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));--> statement-breakpoint
REVOKE UPDATE, DELETE ON "wms"."refund_bank_line" FROM wms_api;
