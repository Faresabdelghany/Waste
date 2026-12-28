-- The customer-facing extras removed (2026-12-28): the Applications and their
-- decisions, the Bulky Bookings with their items and schedules, the Property
-- Groups and their members, and the public door (ADR-0010) — a project's
-- public slug, brand colour, logo and accessibility statement, a drop-off
-- point's public note, and the role `wms_public` with every grant and policy
-- it read the published project through.
--
-- The owner's decision is that what the features held is deleted with them.
-- The stops of the service `bulky` go too, and the hand-written block first
-- gathers them — with a stop moved from one, the tickets about them and their
-- follow-ups — and deletes them with what hangs off them, as
-- `0138_shared_collection_points_removed` did: their proofs, command receipts
-- and ticket bookings, the Plans that order one (the route is asked for its
-- Plan again), the tickets' events and the alerts about them, the outbox
-- events of those rows with their jobs, and the audit trail of all of it. A
-- ticket that stays but was booked into, or recollected by, such a stop loses
-- that reference alone, and a route left without a stop stays. A public note
-- is the office's own words about the point, so it is kept: it is appended to
-- the point's `notes`, on a line of its own. The grants on
-- `operate.bulky-bookings`, `customers.groups`, `customers.applications` and
-- `configure.portals` go, and the outbox events `application-decided`,
-- `bulky-booking-booked` and `bulky-booking-cancelled` with their jobs and
-- their queues.
--
-- `wms_public` logs in as nobody; the API's role was a member of it. Its
-- policies are dropped by name and its privileges revoked, and the role is
-- then dropped as `0112_powersync_removed` dropped `wms_sync`: roles belong to
-- the cluster, so where another database of it still grants to the role (a
-- test database, the developer's own) the drop is a notice and the last one
-- to let go drops it. A backup taken before this file names the role in its
-- grants, so it no longer restores where the role is gone.
--
-- drizzle-kit's statements are reordered: the policies leave before the
-- columns they read, and the keys, indexes, checks and columns before the
-- tables, since `DROP TABLE … CASCADE` would take the foreign keys first and
-- their explicit drops would then fail.
DROP POLICY "collection_group_public_door" ON "wms"."collection_group";
--> statement-breakpoint
DROP POLICY "collection_group_container_public_door" ON "wms"."collection_group_container";
--> statement-breakpoint
DROP POLICY "container_service_placement_public_door" ON "wms"."container_service_placement";
--> statement-breakpoint
DROP POLICY "drop_off_point_public_door" ON "wms"."drop_off_point";
--> statement-breakpoint
DROP POLICY "drop_off_point_exception_public_door" ON "wms"."drop_off_point_exception";
--> statement-breakpoint
DROP POLICY "drop_off_point_fraction_public_door" ON "wms"."drop_off_point_fraction";
--> statement-breakpoint
DROP POLICY "drop_off_point_hours_public_door" ON "wms"."drop_off_point_hours";
--> statement-breakpoint
DROP POLICY "generation_match_public_door" ON "wms"."generation_match";
--> statement-breakpoint
DROP POLICY "holiday_list_public_door" ON "wms"."holiday_list";
--> statement-breakpoint
DROP POLICY "holiday_list_holiday_public_door" ON "wms"."holiday_list_holiday";
--> statement-breakpoint
DROP POLICY "project_public_door" ON "wms"."project";
--> statement-breakpoint
DROP POLICY "property_public_door" ON "wms"."property";
--> statement-breakpoint
DROP POLICY "route_public_door" ON "wms"."route";
--> statement-breakpoint
DROP POLICY "route_scheme_public_door" ON "wms"."route_scheme";
--> statement-breakpoint
DROP POLICY "route_scheme_season_public_door" ON "wms"."route_scheme_season";
--> statement-breakpoint
DROP POLICY "subscription_public_door" ON "wms"."subscription";
--> statement-breakpoint
DROP POLICY "subscription_pause_public_door" ON "wms"."subscription_pause";
--> statement-breakpoint
DROP POLICY "waste_fraction_public_door" ON "wms"."waste_fraction";
--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA wms FROM wms_public;
--> statement-breakpoint
REVOKE ALL ON SCHEMA wms FROM wms_public;
--> statement-breakpoint
DO $$
DECLARE
  waits text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  BEGIN
    DROP ROLE IF EXISTS wms_public;
  EXCEPTION
    WHEN dependent_objects_still_exist OR lock_not_available THEN
      RAISE NOTICE 'wms_public kept: % (another database of the cluster still holds it, and the last to let go drops it)', SQLERRM;
  END;
  PERFORM set_config('lock_timeout', waits, true);
END
$$;
--> statement-breakpoint
DO $$
DECLARE
  added int;
BEGIN
  CREATE TEMP TABLE "bulky_doomed" ("kind" text NOT NULL, "id" uuid NOT NULL, PRIMARY KEY ("kind", "id")) ON COMMIT DROP;

  INSERT INTO "bulky_doomed" SELECT 'pickup', p."id" FROM "wms"."pickup" AS p WHERE p."service" = 'bulky' OR p."bulky_booking_id" IS NOT NULL;
  LOOP
    INSERT INTO "bulky_doomed" SELECT 'pickup', x."id" FROM "wms"."pickup" AS x WHERE x."moved_from_pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup') AND x."id" NOT IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
  INSERT INTO "bulky_doomed" SELECT 'ticket', t."id" FROM "wms"."ticket" AS t WHERE t."pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
  LOOP
    INSERT INTO "bulky_doomed" SELECT 'ticket', x."id" FROM "wms"."ticket" AS x WHERE x."parent_ticket_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket') AND x."id" NOT IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
  INSERT INTO "bulky_doomed" SELECT 'alert', a."id" FROM "wms"."alert" AS a WHERE a."ticket_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
  INSERT INTO "bulky_doomed" SELECT 'command', c."id" FROM "wms"."driver_command" AS c WHERE c."pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
  INSERT INTO "bulky_doomed" SELECT DISTINCT 'plan', s."plan_id" FROM "wms"."plan_stop" AS s WHERE s."pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');

  DELETE FROM "pgboss"."job" AS j USING "wms"."outbox_event" AS o WHERE j."name" LIKE 'outbox.%' AND j."data"->>'id' = o."id"::text AND o."aggregate_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" IN ('pickup', 'ticket', 'command', 'alert'));
  DELETE FROM "wms"."outbox_event" AS o WHERE o."aggregate_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" IN ('pickup', 'ticket', 'command', 'alert'));
  DELETE FROM "wms"."alert" AS a WHERE a."id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'alert');
  DELETE FROM "wms"."ticket_event" AS e WHERE e."ticket_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."ticket_booking" AS b WHERE b."ticket_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket') OR b."pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
  UPDATE "wms"."ticket" AS t SET "booked_route_id" = NULL, "booked_pickup_id" = NULL WHERE t."booked_pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup') AND t."id" NOT IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
  UPDATE "wms"."ticket" AS t SET "recollection_route_id" = NULL, "recollection_pickup_id" = NULL WHERE t."recollection_pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup') AND t."id" NOT IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."ticket" AS t WHERE t."id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."proof_of_service" AS p WHERE p."pickup_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
  DELETE FROM "wms"."driver_command" AS c WHERE c."id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'command');
  UPDATE "wms"."route" AS r SET "active_plan_id" = NULL WHERE r."active_plan_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan_leg" AS l WHERE l."plan_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan_stop" AS s WHERE s."plan_id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan" AS p WHERE p."id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."pickup" AS p WHERE p."id" IN (SELECT d."id" FROM "bulky_doomed" AS d WHERE d."kind" = 'pickup');
  DELETE FROM "wms"."audit_event" AS a WHERE a."row_id" IN (SELECT d."id" FROM "bulky_doomed" AS d) OR a."parent_id" IN (SELECT d."id" FROM "bulky_doomed" AS d);

  DROP TABLE "bulky_doomed";
END
$$;
--> statement-breakpoint
DELETE FROM "wms"."role_grant" WHERE "module_key" IN ('operate.bulky-bookings', 'customers.groups', 'customers.applications', 'configure.portals');
--> statement-breakpoint
DELETE FROM "pgboss"."job" AS j USING "wms"."outbox_event" AS o WHERE j."name" LIKE 'outbox.%' AND j."data"->>'id' = o."id"::text AND o."kind" IN ('application-decided', 'bulky-booking-booked', 'bulky-booking-cancelled');
--> statement-breakpoint
DELETE FROM "wms"."outbox_event" WHERE "kind" IN ('application-decided', 'bulky-booking-booked', 'bulky-booking-cancelled');
--> statement-breakpoint
DELETE FROM "pgboss"."job" WHERE "name" = 'outbox.dead' AND "source_name" ~ '^outbox\.(application-decided|bulky-booking-booked|bulky-booking-cancelled)\.';
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" ~ '^outbox\.(application-decided|bulky-booking-booked|bulky-booking-cancelled)\.';
--> statement-breakpoint
UPDATE "wms"."drop_off_point" SET "notes" = concat_ws(E'\n', nullif(btrim("notes"), ''), btrim("public_note")) WHERE btrim("public_note") <> '';
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_bulky_booking_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."pickup_bulky_booking_id_key";
--> statement-breakpoint
DROP INDEX "wms"."pickup_bulky_booking_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_public_slug_shape";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_brand_color_shape";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_logo_url_shape";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_accessibility_statement_url_shape";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" DROP CONSTRAINT "outbox_event_aggregate_kind_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_bulky_shape";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_service_one_of";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_service_container_shape";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP CONSTRAINT "project_public_slug_key";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "public_slug";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "brand_color";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "logo_url";
--> statement-breakpoint
ALTER TABLE "wms"."project" DROP COLUMN "accessibility_statement_url";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP COLUMN "bulky_booking_id";
--> statement-breakpoint
ALTER TABLE "wms"."drop_off_point" DROP COLUMN "public_note";
--> statement-breakpoint
DROP TABLE "wms"."property_group" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."property_group_member" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."bulky_booking" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."bulky_booking_item" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."bulky_schedule" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."application" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."application_decision" CASCADE;
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_kind_one_of" CHECK ("wms"."outbox_event"."kind" in ('route-dispatched', 'route-started', 'route-completed', 'route-cancelled', 'route-reassigned', 'route-problem-reported', 'pickup-completed', 'pickup-failed', 'pickup-skipped', 'pickup-problem-reported', 'pickup-corrected', 'unload-recorded', 'command-rejected', 'ticket-opened', 'ticket-completed', 'ticket-rejected', 'alert-raised', 'ticket-assigned', 'ticket-replied', 'weight-reviewed', 'scale-ticket-completed', 'scale-ticket-voided'));
--> statement-breakpoint
ALTER TABLE "wms"."outbox_event" ADD CONSTRAINT "outbox_event_aggregate_kind_one_of" CHECK ("wms"."outbox_event"."aggregate_kind" in ('route', 'pickup', 'unload', 'command', 'ticket', 'alert', 'scale-ticket'));
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_one_of" CHECK ("wms"."pickup"."service" in ('empty', 'deliver', 'remove', 'swap', 'repair', 'wash', 'clear'));
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_container_shape" CHECK ("wms"."pickup"."service" in ('empty', 'clear') or "wms"."pickup"."container_id" is not null);
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('application', 'application_decision', 'bulky_booking', 'bulky_booking_item', 'bulky_schedule', 'property_group', 'property_group_member') OR "parent_table" IN ('application', 'application_decision', 'bulky_booking', 'bulky_booking_item', 'bulky_schedule', 'property_group', 'property_group_member');
