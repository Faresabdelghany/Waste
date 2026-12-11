CREATE TABLE "wms"."api_key" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_account_id" uuid NOT NULL,
	"account_kind" text DEFAULT 'api-client' NOT NULL,
	"secret_sha256" text NOT NULL,
	"hint" text NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_key_account_kind" CHECK ("wms"."api_key"."account_kind" = 'api-client'),
	CONSTRAINT "api_key_secret_sha256_shape" CHECK ("wms"."api_key"."secret_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "api_key_hint_shape" CHECK (length("wms"."api_key"."hint") = 4)
);
--> statement-breakpoint
ALTER TABLE "wms"."user_account" ADD COLUMN "kind" text DEFAULT 'person' NOT NULL;--> statement-breakpoint
-- Moved up by hand (migrations/README.md): the key an API Key points at
-- comes before the reference that points at it.
ALTER TABLE "wms"."user_account" ADD CONSTRAINT "user_account_id_kind_key" UNIQUE("company_id","id","kind");--> statement-breakpoint
ALTER TABLE "wms"."api_key" ADD CONSTRAINT "api_key_user_account_id_account_kind_fk" FOREIGN KEY ("company_id","user_account_id","account_kind") REFERENCES "wms"."user_account"("company_id","id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_key_user_account_id_idx" ON "wms"."api_key" USING btree ("company_id","user_account_id");--> statement-breakpoint
ALTER TABLE "wms"."user_account" ADD CONSTRAINT "user_account_kind_one_of" CHECK ("wms"."user_account"."kind" in ('person', 'api-client'));--> statement-breakpoint
ALTER TABLE "wms"."user_account" ADD CONSTRAINT "user_account_api_client_shape" CHECK ("wms"."user_account"."kind" = 'person' or ("wms"."user_account"."auth_user_id" is null and "wms"."user_account"."service_provider_id" is null and not "wms"."user_account"."all_projects" and not "wms"."user_account"."primary_administrator"));
--> statement-breakpoint
-- Hand-written from here on (migrations/README.md). M8 of #293, ADR-0012:
-- API Clients, a company's machine principals, and their API Keys. The new
-- `kind` column is backfilled `person` by its default, so every account that
-- exists passes `user_account_api_client_shape` by construction. The key's
-- table is fenced like every table, its rows audited under their account
-- with the secret's hash left out of the log.
ALTER TABLE "wms"."api_key" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "api_key_tenant_fence" ON "wms"."api_key" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "api_key_touch_updated_at" BEFORE UPDATE ON "wms"."api_key" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "api_key_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."api_key" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('user_account', 'user_account_id', 'secret_sha256');
--> statement-breakpoint
-- The access token hook of 0005, replaced whole (an applied file is never
-- edited; CREATE OR REPLACE keeps the owner and the privileges, so the grant
-- of 0002 and the revokes of 0002 and 0003 stand). What changed: a Login is
-- bound to, and signs in as, a person's account alone. An API Client's
-- account carries an address no mailbox answers, but the address is not the
-- fence: whatever Login ever carries it, this hook binds it to no API Client,
-- and the shape check above would refuse the binding if it tried.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  login uuid := (event->>'user_id')::uuid;
  address text := lower(event->'claims'->>'email');
  account record;
  invitations integer;
begin
  if login is null then
    return event;
  end if;
  select company_id, deactivated_at
    into account
    from wms.user_account
   where auth_user_id = login
     and kind = 'person';
  if not found then
    -- First sign-in: the invited account whose address this is, if it is still
    -- open and if it is the only one. Two open invitations are bound to neither.
    select count(*)
      into invitations
      from wms.user_account
     where email = address
       and auth_user_id is null
       and deactivated_at is null
       and kind = 'person';
    if invitations <> 1 then
      return event;
    end if;
    update wms.user_account
       set auth_user_id = login
     where email = address
       and auth_user_id is null
       and deactivated_at is null
       and kind = 'person'
    returning company_id, deactivated_at into account;
    if not found then
      return event;
    end if;
  end if;
  if account.deactivated_at is not null then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This account is deactivated'));
  end if;
  return jsonb_set(
    event,
    '{claims,app_metadata}',
    jsonb_set(coalesce(event->'claims'->'app_metadata', '{}'::jsonb), '{company_id}', to_jsonb(account.company_id))
  );
end
$$;
