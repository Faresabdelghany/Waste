CREATE TABLE "wms"."unloading_station_project" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unloading_station_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	CONSTRAINT "unloading_station_project_membership_key" UNIQUE("company_id","unloading_station_id","project_id")
);
--> statement-breakpoint
ALTER TABLE "wms"."unloading_station_project" ADD CONSTRAINT "unloading_station_project_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."unloading_station_project" ADD CONSTRAINT "unloading_station_project_unloading_station_id_fk" FOREIGN KEY ("company_id","unloading_station_id") REFERENCES "wms"."unloading_station"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."unloading_station_project" ADD CONSTRAINT "unloading_station_project_project_id_fk" FOREIGN KEY ("company_id","project_id") REFERENCES "wms"."project"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unloading_station_project_project_id_idx" ON "wms"."unloading_station_project" USING btree ("company_id","project_id");--> statement-breakpoint
ALTER TABLE "wms"."unloading_station_project" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "unloading_station_project_tenant_fence" ON "wms"."unloading_station_project" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "unloading_station_project_touch_updated_at" BEFORE UPDATE ON "wms"."unloading_station_project" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "unloading_station_project_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."unloading_station_project" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('unloading_station', 'unloading_station_id');
