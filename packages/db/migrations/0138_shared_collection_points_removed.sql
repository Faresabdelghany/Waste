-- Shared Collection Points removed (2026-12-28): the point and its members go
-- with everything that named one — the two tables, the
-- `shared_collection_point_id` of a subscription, a placement (the public
-- placement), a stop, a ticket, a bulky booking and an application, the
-- subscription's generated `location_id` that made a one-of-two place one
-- key, and the grants on `customers.shared`. A subscription, a placement and a
-- bulky booking are at a Property from here on (`NOT NULL`), a stop at a
-- Property or, for a clearance, at its own point, and the subscription's
-- exclusion constraint keys on `property_id` where it keyed on `location_id`.
--
-- The owner's decision is that what stood at a shared point is deleted with
-- the feature, so the hand-written block first gathers it — the subscriptions
-- at a point; their placements and the public ones; the bulky bookings and
-- the applications there (and an application about such a subscription); the
-- stops at a point, of such a subscription or of such a booking, and a stop
-- moved from one; the tickets at a point or about such a stop, and their
-- follow-ups — and deletes it with what hangs off it: the stops' proofs,
-- command receipts and ticket bookings, the Plans that order one (the route
-- is asked for its Plan again), the tickets' events and the alerts about
-- them, the pauses, the stock movements that name such a placement and their
-- corrections (so a container issued to a point reads where it stood before
-- the issue), the billable events with their reversals, the outbox events of
-- those rows with their pg-boss jobs, and the audit trail of all of it. A
-- ticket that stays but was booked into, or recollected by, such a stop
-- loses that reference alone.
--
-- One thing is refused instead of deleted (migrations/README.md, "A column
-- dropped from a table already applied"; as `0132_site_visits_removed`): a
-- billable event an invoice line or a settlement line names is invoiced
-- history, so the migration stops while one of those to be deleted stands,
-- and whoever has such a database credits it first.
--
-- drizzle-kit's statements are reordered: the keys, indexes, checks and
-- columns leave before the tables drop, since `DROP TABLE … CASCADE` would
-- take the foreign keys first and their explicit drops would then fail, and
-- `location_id` leaves (its exclusion constraint before it) ahead of the
-- column it is generated from.
DO $$
DECLARE
  billed int;
  first record;
  added int;
BEGIN
  CREATE TEMP TABLE "shared_point_doomed" ("kind" text NOT NULL, "id" uuid NOT NULL, PRIMARY KEY ("kind", "id")) ON COMMIT DROP;

  INSERT INTO "shared_point_doomed" SELECT 'subscription', s."id" FROM "wms"."subscription" AS s WHERE s."shared_collection_point_id" IS NOT NULL;
  INSERT INTO "shared_point_doomed" SELECT 'placement', p."id" FROM "wms"."container_service_placement" AS p WHERE p."shared_collection_point_id" IS NOT NULL OR p."subscription_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription');
  INSERT INTO "shared_point_doomed" SELECT 'booking', b."id" FROM "wms"."bulky_booking" AS b WHERE b."shared_collection_point_id" IS NOT NULL;
  INSERT INTO "shared_point_doomed" SELECT 'application', a."id" FROM "wms"."application" AS a WHERE a."shared_collection_point_id" IS NOT NULL OR a."subscription_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription');
  INSERT INTO "shared_point_doomed" SELECT 'pickup', p."id" FROM "wms"."pickup" AS p WHERE p."shared_collection_point_id" IS NOT NULL OR p."subscription_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription') OR p."bulky_booking_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'booking');
  LOOP
    INSERT INTO "shared_point_doomed" SELECT 'pickup', p."id" FROM "wms"."pickup" AS p WHERE p."moved_from_pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup') AND p."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
  INSERT INTO "shared_point_doomed" SELECT 'ticket', t."id" FROM "wms"."ticket" AS t WHERE t."shared_collection_point_id" IS NOT NULL OR t."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  LOOP
    INSERT INTO "shared_point_doomed" SELECT 'ticket', t."id" FROM "wms"."ticket" AS t WHERE t."parent_ticket_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket') AND t."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
  INSERT INTO "shared_point_doomed" SELECT 'alert', a."id" FROM "wms"."alert" AS a WHERE a."ticket_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  INSERT INTO "shared_point_doomed" SELECT 'command', c."id" FROM "wms"."driver_command" AS c WHERE c."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  INSERT INTO "shared_point_doomed" SELECT DISTINCT 'plan', s."plan_id" FROM "wms"."plan_stop" AS s WHERE s."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  INSERT INTO "shared_point_doomed" SELECT 'movement', m."id" FROM "wms"."stock_movement" AS m WHERE m."placement_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'placement');
  LOOP
    INSERT INTO "shared_point_doomed" SELECT 'movement', m."id" FROM "wms"."stock_movement" AS m WHERE m."corrects_movement_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'movement') AND m."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'movement');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;
  INSERT INTO "shared_point_doomed" SELECT 'event', e."id" FROM "wms"."billable_event" AS e WHERE e."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup') OR e."subscription_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription') OR e."placement_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'placement') OR e."ticket_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  LOOP
    INSERT INTO "shared_point_doomed" SELECT 'event', e."id" FROM "wms"."billable_event" AS e WHERE e."reverses_event_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'event') AND e."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'event');
    GET DIAGNOSTICS added = ROW_COUNT;
    EXIT WHEN added = 0;
  END LOOP;

  SELECT count(*) INTO billed FROM "wms"."billable_event" AS e WHERE e."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'event') AND (EXISTS (SELECT 1 FROM "wms"."invoice_line" AS l WHERE l."company_id" = e."company_id" AND l."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."settlement_line" AS s WHERE s."company_id" = e."company_id" AND s."billable_event_id" = e."id"));
  IF billed > 0 THEN
    SELECT e."company_id", e."id" INTO first FROM "wms"."billable_event" AS e WHERE e."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'event') AND (EXISTS (SELECT 1 FROM "wms"."invoice_line" AS l WHERE l."company_id" = e."company_id" AND l."billable_event_id" = e."id") OR EXISTS (SELECT 1 FROM "wms"."settlement_line" AS s WHERE s."company_id" = e."company_id" AND s."billable_event_id" = e."id")) ORDER BY e."id" LIMIT 1;
    RAISE EXCEPTION 'billable_event holds % event(s) of a subscription, a placement, a stop or a ticket at a shared collection point that an invoice line or a settlement line names (the first: company %, event %); they are invoiced history, so credit and remove them before Shared Collection Points are removed', billed, first.company_id, first.id;
  END IF;

  DELETE FROM "pgboss"."job" AS j USING "wms"."outbox_event" AS o WHERE j."name" LIKE 'outbox.%' AND j."data"->>'id' = o."id"::text AND o."aggregate_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" IN ('pickup', 'ticket', 'application', 'booking', 'command', 'alert'));
  DELETE FROM "wms"."outbox_event" AS o WHERE o."aggregate_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" IN ('pickup', 'ticket', 'application', 'booking', 'command', 'alert'));
  DELETE FROM "wms"."billable_event" AS e WHERE e."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'event');
  DELETE FROM "wms"."alert" AS a WHERE a."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'alert');
  DELETE FROM "wms"."ticket_event" AS e WHERE e."ticket_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."ticket_booking" AS b WHERE b."ticket_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket') OR b."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  UPDATE "wms"."ticket" AS t SET "booked_route_id" = NULL, "booked_pickup_id" = NULL WHERE t."booked_pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup') AND t."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  UPDATE "wms"."ticket" AS t SET "recollection_route_id" = NULL, "recollection_pickup_id" = NULL WHERE t."recollection_pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup') AND t."id" NOT IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."ticket" AS t WHERE t."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'ticket');
  DELETE FROM "wms"."proof_of_service" AS p WHERE p."pickup_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  DELETE FROM "wms"."driver_command" AS c WHERE c."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'command');
  UPDATE "wms"."route" AS r SET "active_plan_id" = NULL WHERE r."active_plan_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan_leg" AS l WHERE l."plan_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan_stop" AS s WHERE s."plan_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."plan" AS p WHERE p."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'plan');
  DELETE FROM "wms"."pickup" AS p WHERE p."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'pickup');
  DELETE FROM "wms"."bulky_booking_item" AS i WHERE i."booking_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'booking');
  DELETE FROM "wms"."bulky_booking" AS b WHERE b."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'booking');
  DELETE FROM "wms"."application_decision" AS d WHERE d."application_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'application');
  DELETE FROM "wms"."application" AS a WHERE a."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'application');
  DELETE FROM "wms"."stock_movement" AS m WHERE m."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'movement');
  DELETE FROM "wms"."subscription_pause" AS p WHERE p."subscription_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription');
  DELETE FROM "wms"."container_service_placement" AS p WHERE p."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'placement');
  DELETE FROM "wms"."subscription" AS s WHERE s."id" IN (SELECT d."id" FROM "shared_point_doomed" AS d WHERE d."kind" = 'subscription');
  DELETE FROM "wms"."audit_event" AS a WHERE a."row_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d) OR a."parent_id" IN (SELECT d."id" FROM "shared_point_doomed" AS d);

  DROP TABLE "shared_point_doomed";
END
$$;
--> statement-breakpoint
DELETE FROM "wms"."role_grant" WHERE "module_key" = 'customers.shared';
--> statement-breakpoint
ALTER TABLE "wms"."subscription" DROP CONSTRAINT "subscription_no_overlap";
--> statement-breakpoint
ALTER TABLE "wms"."subscription" DROP CONSTRAINT "subscription_location_exactly_one";
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" DROP CONSTRAINT "container_service_placement_served_exactly_one";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_place_exactly_one";
--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" DROP CONSTRAINT "bulky_booking_place_exactly_one";
--> statement-breakpoint
ALTER TABLE "wms"."application" DROP CONSTRAINT "application_one_place";
--> statement-breakpoint
ALTER TABLE "wms"."subscription" DROP CONSTRAINT "subscription_shared_collection_point_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" DROP CONSTRAINT "container_service_placement_shared_collection_point_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_shared_collection_point_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_shared_collection_point_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" DROP CONSTRAINT "bulky_booking_shared_collection_point_id_fk";
--> statement-breakpoint
ALTER TABLE "wms"."application" DROP CONSTRAINT "application_shared_collection_point_id_fk";
--> statement-breakpoint
DROP INDEX "wms"."subscription_shared_collection_point_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."container_service_placement_shared_collection_point_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."pickup_shared_collection_point_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."ticket_shared_collection_point_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."bulky_booking_shared_collection_point_id_idx";
--> statement-breakpoint
DROP INDEX "wms"."application_shared_collection_point_id_idx";
--> statement-breakpoint
ALTER TABLE "wms"."subscription" DROP COLUMN "location_id";
--> statement-breakpoint
ALTER TABLE "wms"."subscription" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."application" DROP COLUMN "shared_collection_point_id";
--> statement-breakpoint
ALTER TABLE "wms"."shared_collection_point_member" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wms"."shared_collection_point" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "wms"."shared_collection_point_member" CASCADE;
--> statement-breakpoint
DROP TABLE "wms"."shared_collection_point" CASCADE;
--> statement-breakpoint
ALTER TABLE "wms"."subscription" ALTER COLUMN "property_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "wms"."container_service_placement" ALTER COLUMN "subscription_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" ALTER COLUMN "property_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_place_exactly_one" CHECK (("wms"."pickup"."property_id" is not null)::int + ("wms"."pickup"."location" is not null)::int = 1);
--> statement-breakpoint
ALTER TABLE "wms"."subscription" ADD CONSTRAINT "subscription_no_overlap" EXCLUDE USING gist ("company_id" WITH =, "agreement_id" WITH =, "product_id" WITH =, "property_id" WITH =, daterange("valid_from", "valid_to", '[)') WITH &&);
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" IN ('shared_collection_point', 'shared_collection_point_member') OR "parent_table" IN ('shared_collection_point', 'shared_collection_point_member');
