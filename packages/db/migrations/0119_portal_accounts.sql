CREATE TABLE "wms"."portal_account" (
	"id" uuid PRIMARY KEY DEFAULT wms.uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"customer_id" uuid NOT NULL,
	"email" text NOT NULL,
	"auth_user_id" uuid,
	"deactivated_at" timestamp with time zone,
	CONSTRAINT "portal_account_auth_user_id_key" UNIQUE("auth_user_id"),
	CONSTRAINT "portal_account_email_key" UNIQUE("company_id","email"),
	CONSTRAINT "portal_account_tenant_key" UNIQUE("company_id","id"),
	CONSTRAINT "portal_account_email_lowercase" CHECK ("wms"."portal_account"."email" = lower("wms"."portal_account"."email"))
);
--> statement-breakpoint
ALTER TABLE "wms"."portal_account" ADD CONSTRAINT "portal_account_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "wms"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wms"."portal_account" ADD CONSTRAINT "portal_account_customer_id_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "wms"."customer"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portal_account_email_idx" ON "wms"."portal_account" USING btree ("email");--> statement-breakpoint
CREATE INDEX "portal_account_customer_id_idx" ON "wms"."portal_account" USING btree ("company_id","customer_id");--> statement-breakpoint
ALTER TABLE "wms"."portal_account" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "portal_account_tenant_fence" ON "wms"."portal_account" AS PERMISSIVE FOR ALL TO wms_api USING ("company_id" = (select wms.current_company_id())) WITH CHECK ("company_id" = (select wms.current_company_id()));
--> statement-breakpoint
CREATE TRIGGER "portal_account_touch_updated_at" BEFORE UPDATE ON "wms"."portal_account" FOR EACH ROW EXECUTE FUNCTION wms.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER "portal_account_audit_trail" AFTER INSERT OR UPDATE OR DELETE ON "wms"."portal_account" FOR EACH ROW EXECUTE FUNCTION wms.audit_row('customer', 'customer_id');
--> statement-breakpoint
-- Hand-written from here on (migrations/README.md). A Login is one kind or
-- the other (#382): a User Account's or a Portal Account's, never both. The
-- hook below binds an address only when one open invitation of either kind
-- carries it; this trigger is the backstop under it and under every other
-- writer (the owner's Login tooling, a hand-made binding), refusing a row of
-- either table that names a Login the other holds, as the unique violation
-- it is. SECURITY DEFINER because the other table's row may be another
-- company's, which the API role's fence would hide; it reads one column of it
-- and returns nothing. A race between two bindings of one Login in the two
-- tables at once is not covered: Auth runs the hook once per token issue, and
-- the hook binds one kind.
CREATE FUNCTION wms.login_is_one_kind() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if new.auth_user_id is null then
    return new;
  end if;
  if tg_table_name = 'user_account' then
    if exists (select 1 from wms.portal_account where auth_user_id = new.auth_user_id) then
      raise exception 'This Login is a Portal Account''s: a Login is one kind, never also a User Account'
        using errcode = '23505', constraint = 'login_is_one_kind';
    end if;
  elsif exists (select 1 from wms.user_account where auth_user_id = new.auth_user_id) then
    raise exception 'This Login is a User Account''s: a Login is one kind, never also a Portal Account'
      using errcode = '23505', constraint = 'login_is_one_kind';
  end if;
  return new;
end
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION wms.login_is_one_kind() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER "user_account_login_is_one_kind" BEFORE INSERT OR UPDATE OF "auth_user_id" ON "wms"."user_account" FOR EACH ROW EXECUTE FUNCTION wms.login_is_one_kind();
--> statement-breakpoint
CREATE TRIGGER "portal_account_login_is_one_kind" BEFORE INSERT OR UPDATE OF "auth_user_id" ON "wms"."portal_account" FOR EACH ROW EXECUTE FUNCTION wms.login_is_one_kind();
--> statement-breakpoint
-- The access token hook of 0005, replaced whole (an applied file is never
-- edited; CREATE OR REPLACE keeps the owner and the privileges, so the GRANT
-- of 0002 and the REVOKEs of 0002 and 0003 stand). What changed (#382):
--
-- * A Login bound to a Portal Account is the portal's: its token carries the
--   account's company as `app_metadata.company_id`, as an office token does,
--   and its Customer as `app_metadata.customer_id`, which only a portal token
--   carries. The API's office guard refuses a token with that claim, and the
--   portal door asks for it (apps/api/src/auth/portal.ts).
-- * An office token never carries `customer_id`, whatever Auth's stored
--   metadata holds, so the claim is the hook's word and no one else's.
-- * The first sign-in counts the open invitations of both kinds carrying the
--   address and binds only when there is exactly one, in either table: two
--   are bound to neither and the event comes back unchanged, as two
--   companies' office invitations were (#76), so a Login is never bound as
--   both, and the API's 403 says there is no account.
-- * A deactivated Portal Account is refused as a deactivated User Account is.
-- * Kept from the API Keys' replacement (#396): a Login is bound to, and signs
--   in as, a person's User Account alone (`kind = 'person'`), never an API
--   Client's, whose address no mailbox answers.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  login uuid := (event->>'user_id')::uuid;
  address text := lower(event->'claims'->>'email');
  bound_kind text;
  bound_company uuid;
  bound_customer uuid;
  bound_deactivated timestamptz;
  office_invitations integer;
  portal_invitations integer;
  metadata jsonb;
begin
  if login is null then
    return event;
  end if;
  select company_id, deactivated_at
    into bound_company, bound_deactivated
    from wms.user_account
   where auth_user_id = login
     and kind = 'person';
  if found then
    bound_kind := 'office';
  else
    select company_id, customer_id, deactivated_at
      into bound_company, bound_customer, bound_deactivated
      from wms.portal_account
     where auth_user_id = login;
    if found then
      bound_kind := 'portal';
    end if;
  end if;
  if bound_kind is null then
    -- First sign-in: the one open invitation, of either kind, whose address
    -- this is. Two or more, of one kind or of both, are bound to none.
    select count(*)
      into office_invitations
      from wms.user_account
     where email = address
       and auth_user_id is null
       and deactivated_at is null
       and kind = 'person';
    select count(*)
      into portal_invitations
      from wms.portal_account
     where email = address
       and auth_user_id is null
       and deactivated_at is null;
    if office_invitations + portal_invitations <> 1 then
      return event;
    end if;
    if office_invitations = 1 then
      update wms.user_account
         set auth_user_id = login
       where email = address
         and auth_user_id is null
         and deactivated_at is null
         and kind = 'person'
      returning company_id, deactivated_at into bound_company, bound_deactivated;
      bound_kind := 'office';
    else
      update wms.portal_account
         set auth_user_id = login
       where email = address
         and auth_user_id is null
         and deactivated_at is null
      returning company_id, customer_id, deactivated_at into bound_company, bound_customer, bound_deactivated;
      bound_kind := 'portal';
    end if;
    if not found then
      return event;
    end if;
  end if;
  if bound_deactivated is not null then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This account is deactivated'));
  end if;
  metadata := jsonb_set(coalesce(event->'claims'->'app_metadata', '{}'::jsonb) - 'customer_id', '{company_id}', to_jsonb(bound_company));
  if bound_kind = 'portal' then
    metadata := jsonb_set(metadata, '{customer_id}', to_jsonb(bound_customer));
  end if;
  return jsonb_set(event, '{claims,app_metadata}', metadata);
end
$$;
