-- Customers removed (2026-12-28), with everything that wrote to one or let one
-- in: the Customers and their Contact Persons, the Parties at a Property, the
-- Portal Accounts (ADR-0013), the message templates and the notification
-- rules with their areas. A `message` is one to a User Account from here on:
-- it loses its template, customer, contact and purpose, and `user_account_id`
-- is `NOT NULL`. A ticket and a vehicle's tare lose their customer, and a
-- ticket type's action loses the message it could send.
--
-- The owner's decision is that what the features held is deleted with them:
-- the tables' rows, the customers' messages with their send jobs, the
-- `send-message` actions, the `customers` import runs with their rows, the
-- outbox events `ticket-replied` with their jobs, the queues of the
-- collection reminders and of the customer notices, the grants on
-- `customers.contacts` and `customers.citizen-portal`, and the audit trail of
-- the dropped tables. What the kept rows said is mapped: a ticket opened in
-- the portal is the office's, and a comment the customer could read is
-- internal.
--
-- The access token hook is replaced whole (CREATE OR REPLACE keeps the owner
-- and the privileges): it binds a Login to, and signs it in as, a person's
-- User Account alone, so a Login that was a customer's gets a token without a
-- company, which every door refuses. The trigger that kept a Login one kind
-- goes with the other kind, and an open Invitation is a User Account's alone.
--
-- drizzle-kit's statements are reordered: each stored value is mapped between
-- its old check leaving and its new one arriving, and the keys, indexes,
-- checks and columns leave before the tables, since `DROP TABLE … CASCADE`
-- would take the foreign keys first and their explicit drops would then fail.
DELETE FROM "wms"."role_grant" WHERE "module_key" IN ('customers.contacts', 'customers.citizen-portal');
--> statement-breakpoint
DELETE FROM "pgboss"."job" AS j USING "wms"."outbox_event" AS o WHERE j."name" LIKE 'outbox.%' AND j."data"->>'id' = o."id"::text AND o."kind" IN ('ticket-replied');
--> statement-breakpoint
DELETE FROM "wms"."outbox_event" WHERE "kind" IN ('ticket-replied');
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" = 'outbox.dead' AND "source_name" ~ '^outbox\.(ticket-replied\..+|.+\.customer-notices)$';
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" = 'messaging.collection-reminders' OR "name" ~ '^outbox\.(ticket-replied\..+|.+\.customer-notices)$';
--> statement-breakpoint
DELETE FROM "pgboss"."job" AS j USING "wms"."message" AS m WHERE j."name" = 'messaging.send' AND j."data"->>'messageId' = m."id"::text AND m."user_account_id" IS NULL;
--> statement-breakpoint
DELETE FROM "wms"."message" WHERE "user_account_id" IS NULL;
--> statement-breakpoint
DELETE FROM "wms"."ticket_type_action" WHERE "kind" = 'send-message';
--> statement-breakpoint
DELETE FROM "wms"."import_run_row" AS r USING "wms"."import_run" AS i WHERE i."company_id" = r."company_id" AND i."id" = r."import_run_id" AND i."kind" = 'customers';
--> statement-breakpoint
DELETE FROM "wms"."import_run" WHERE "kind" = 'customers';
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_source_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" DROP CONSTRAINT "ticket_event_visibility_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" DROP CONSTRAINT "ticket_type_action_recipient_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" DROP CONSTRAINT "ticket_type_action_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" DROP CONSTRAINT "ticket_type_action_kind_shape";
--> statement-breakpoint
ALTER TABLE "wms"."import_run" DROP CONSTRAINT "import_run_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."import_run" DROP CONSTRAINT "import_run_project_shape";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_recipient_exactly_one";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_purpose_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_status_one_of";
--> statement-breakpoint
UPDATE "wms"."ticket" SET "source" = 'office' WHERE "source" = 'portal';
--> statement-breakpoint
UPDATE "wms"."ticket_event" SET "visibility" = 'internal' WHERE "visibility" = 'customer';
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_customer_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_template_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_customer_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_contact_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."vehicle_tare" DROP CONSTRAINT "vehicle_tare_customer_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."ticket_customer_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."message_template_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."message_customer_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."message_contact_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."message_source_event_id_customer_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."vehicle_tare_customer_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."message_source_event_id_user_account_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP COLUMN "customer_id";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" DROP COLUMN "message_template_name";
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" DROP COLUMN "recipient";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP COLUMN "template_id";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP COLUMN "customer_id";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP COLUMN "contact_id";
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP COLUMN "purpose";
--> statement-breakpoint
ALTER TABLE "wms"."vehicle_tare" DROP COLUMN "customer_id";
--> statement-breakpoint
ALTER TABLE "wms"."message" ALTER COLUMN "user_account_id" SET NOT NULL;
--> statement-breakpoint
DROP TRIGGER "user_account_login_is_one_kind" ON "wms"."user_account";
--> statement-breakpoint
DROP TRIGGER "portal_account_login_is_one_kind" ON "wms"."portal_account";
--> statement-breakpoint
DROP FUNCTION wms.login_is_one_kind();
--> statement-breakpoint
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION wms.platform_invitation_open(address text) RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select case when wms.writer_is_platform_operator() then
    exists (select 1 from wms.user_account where email = lower(address) and auth_user_id is null and deactivated_at is null and kind = 'person')
  end
$$;
--> statement-breakpoint
DROP TABLE "wms"."customer" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."customer_contact" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."property_party" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."message_template" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."notification_rule" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."notification_rule_area" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."portal_account" CASCADE;
--> statement-breakpoint
ALTER TABLE "wms"."message" DROP CONSTRAINT "message_project_key";
--> statement-breakpoint
CREATE INDEX "message_project_id_idx" ON "wms"."message" USING btree ("company_id","project_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "message_source_event_id_user_account_id_idx" ON "wms"."message" USING btree ("company_id","source_event_id","user_account_id") WHERE "wms"."message"."source_event_id" is not null;
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_kind_one_of" CHECK ("wms"."outbox_event"."kind" in ('route-dispatched', 'route-started', 'route-completed', 'route-cancelled', 'route-reassigned', 'route-problem-reported', 'pickup-completed', 'pickup-failed', 'pickup-skipped', 'pickup-problem-reported', 'pickup-corrected', 'unload-recorded', 'command-rejected', 'ticket-opened', 'ticket-completed', 'ticket-rejected', 'alert-raised', 'ticket-assigned', 'weight-reviewed', 'scale-ticket-completed', 'scale-ticket-voided'));
--> statement-breakpoint
ALTER TABLE "wms"."ticket" ADD CONSTRAINT "ticket_source_one_of" CHECK ("wms"."ticket"."source" in ('office', 'phone', 'email', 'driver-app', 'dispatch', 'import', 'integration', 'service-provider', 'counting-rule'));
--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" ADD CONSTRAINT "ticket_event_visibility_one_of" CHECK ("wms"."ticket_event"."visibility" in ('internal', 'service-provider'));
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" ADD CONSTRAINT "ticket_type_action_kind_one_of" CHECK ("wms"."ticket_type_action"."kind" in ('assign-team', 'assign-person', 'set-priority', 'set-status', 'open-follow-up', 'plan-in-route'));
--> statement-breakpoint
ALTER TABLE "wms"."ticket_type_action" ADD CONSTRAINT "ticket_type_action_kind_shape" CHECK (case "wms"."ticket_type_action"."kind" when 'assign-team' then "wms"."ticket_type_action"."team_id" is not null and "wms"."ticket_type_action"."user_account_id" is null and "wms"."ticket_type_action"."priority" is null and "wms"."ticket_type_action"."command" is null and "wms"."ticket_type_action"."follow_up_type_id" is null and "wms"."ticket_type_action"."vehicle_id" is null and "wms"."ticket_type_action"."days_ahead" is null and "wms"."ticket_type_action"."resolution" is null when 'assign-person' then "wms"."ticket_type_action"."team_id" is null and "wms"."ticket_type_action"."user_account_id" is not null and "wms"."ticket_type_action"."priority" is null and "wms"."ticket_type_action"."command" is null and "wms"."ticket_type_action"."follow_up_type_id" is null and "wms"."ticket_type_action"."vehicle_id" is null and "wms"."ticket_type_action"."days_ahead" is null and "wms"."ticket_type_action"."resolution" is null when 'set-priority' then "wms"."ticket_type_action"."team_id" is null and "wms"."ticket_type_action"."user_account_id" is null and "wms"."ticket_type_action"."priority" is not null and "wms"."ticket_type_action"."command" is null and "wms"."ticket_type_action"."follow_up_type_id" is null and "wms"."ticket_type_action"."vehicle_id" is null and "wms"."ticket_type_action"."days_ahead" is null and "wms"."ticket_type_action"."resolution" is null when 'set-status' then "wms"."ticket_type_action"."team_id" is null and "wms"."ticket_type_action"."user_account_id" is null and "wms"."ticket_type_action"."priority" is null and "wms"."ticket_type_action"."command" is not null and "wms"."ticket_type_action"."follow_up_type_id" is null and "wms"."ticket_type_action"."vehicle_id" is null and "wms"."ticket_type_action"."days_ahead" is null and ("wms"."ticket_type_action"."command" = 'complete') = ("wms"."ticket_type_action"."resolution" is not null) when 'open-follow-up' then "wms"."ticket_type_action"."team_id" is null and "wms"."ticket_type_action"."user_account_id" is null and "wms"."ticket_type_action"."priority" is null and "wms"."ticket_type_action"."command" is null and "wms"."ticket_type_action"."follow_up_type_id" is not null and "wms"."ticket_type_action"."vehicle_id" is null and "wms"."ticket_type_action"."days_ahead" is null and "wms"."ticket_type_action"."resolution" is null when 'plan-in-route' then "wms"."ticket_type_action"."team_id" is null and "wms"."ticket_type_action"."user_account_id" is null and "wms"."ticket_type_action"."priority" is null and "wms"."ticket_type_action"."command" is null and "wms"."ticket_type_action"."follow_up_type_id" is null and "wms"."ticket_type_action"."vehicle_id" is not null and "wms"."ticket_type_action"."days_ahead" is not null and "wms"."ticket_type_action"."resolution" is null else false end);
--> statement-breakpoint
ALTER TABLE "wms"."import_run" ADD CONSTRAINT "import_run_kind_one_of" CHECK ("wms"."import_run"."kind" in ('properties', 'containers', 'waste-fractions', 'container-types', 'vehicle-types', 'vehicles', 'drivers', 'collection-calendars', 'planning-areas'));
--> statement-breakpoint
ALTER TABLE "wms"."import_run" ADD CONSTRAINT "import_run_project_shape" CHECK (("wms"."import_run"."kind" in ('waste-fractions', 'container-types', 'vehicle-types')) = ("wms"."import_run"."project_id" is null));
--> statement-breakpoint
ALTER TABLE "wms"."message" ADD CONSTRAINT "message_status_one_of" CHECK ("wms"."message"."status" in ('queued', 'sent', 'failed'));
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('customer', 'customer_contact', 'message_template', 'notification_rule', 'notification_rule_area', 'portal_account', 'property_party') OR "parent_table" IN ('customer', 'customer_contact', 'message_template', 'notification_rule', 'notification_rule_area', 'portal_account', 'property_party');
