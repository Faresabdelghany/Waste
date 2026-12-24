CREATE TABLE "wms"."platform_operator" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_account_id" uuid NOT NULL,
	CONSTRAINT "platform_operator_user_account_id_key" UNIQUE("company_id","user_account_id")
);
--> statement-breakpoint
ALTER TABLE "wms"."platform_operator" ADD CONSTRAINT "platform_operator_user_account_id_fk" FOREIGN KEY ("company_id","user_account_id") REFERENCES "wms"."user_account"("company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "wms"."platform_operator" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "platform_operator_tenant_fence" ON "wms"."platform_operator" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "platform_operator_touch_updated_at" BEFORE UPDATE ON "wms"."platform_operator" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
-- Hand-written from here on (migrations/README.md). Who is a Platform Operator
-- is the owner's to say (ADR-0015): the API's role reads the table and writes
-- nothing in it, so no route can make one.
REVOKE INSERT, UPDATE, DELETE ON "wms"."platform_operator" FROM wms_api;
--> statement-breakpoint
-- Whether the transaction's writer (`actAs`, src/tenant.ts) is an active
-- Platform Operator of the company the transaction is fenced to. The two
-- functions below, which read past the fence, ask it themselves, so the
-- database holds the rule as well as the API's door.
CREATE FUNCTION wms.writer_is_platform_operator() RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select exists (
    select 1
      from wms.platform_operator o
      join wms.user_account a on a.company_id = o.company_id and a.id = o.user_account_id
     where o.company_id = wms.current_company_id()
       and o.user_account_id = nullif(current_setting('wms.user_account_id', true), '')::uuid
       and a.kind = 'person'
       and a.deactivated_at is null
  )
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION wms.writer_is_platform_operator() FROM PUBLIC;
--> statement-breakpoint
-- Every Company with its count of Projects and its primary administrator, for
-- a Platform Operator; no row for anyone else.
CREATE FUNCTION wms.platform_companies() RETURNS TABLE (
  id uuid, created_at timestamptz, updated_at timestamptz, name text, legal_name text, registration_number text, country text, status text,
  project_count integer, administrator_name text, administrator_email text, administrator_signed_in boolean
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select c.id, c.created_at, c.updated_at, c.name, c.legal_name, c.registration_number, c.country, c.status,
         (select count(*)::integer from wms.project p where p.company_id = c.id),
         a.full_name, a.email, a.auth_user_id is not null
    from wms.company c
    left join wms.user_account a on a.company_id = c.id and a.primary_administrator
   where (select wms.writer_is_platform_operator())
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION wms.platform_companies() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION wms.platform_companies() TO wms_api;
--> statement-breakpoint
-- Whether an address has an open Invitation in any company, of either kind:
-- the access token hook binds a Login to the one open Invitation carrying its
-- address, and two would bind neither. Null for anyone but a Platform Operator.
CREATE FUNCTION wms.platform_invitation_open(address text) RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case when wms.writer_is_platform_operator() then
    exists (select 1 from wms.user_account where email = lower(address) and auth_user_id is null and deactivated_at is null and kind = 'person')
    or exists (select 1 from wms.portal_account where email = lower(address) and auth_user_id is null and deactivated_at is null)
  end
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION wms.platform_invitation_open(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION wms.platform_invitation_open(text) TO wms_api;
