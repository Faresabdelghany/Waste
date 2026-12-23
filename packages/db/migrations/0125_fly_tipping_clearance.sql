-- Fly-tipping cleared as a stop (M12 of #293, part 2 of #400): a ticket gains
-- a point, `ticket.location`, and a kind, `fly-tipping`; a stop gains the
-- service `clear`, which stands at a point, `pickup.location`, in place of an
-- address, and only a clearance does (`pickup_location_shape`). drizzle-kit's
-- statements first; then, hand-written and run by the owner, every company is
-- given the new kind's default Ticket Type (src/sql/ticket-types.ts,
-- `ticketTypeSeedOf`), as 0099 gave it the others, so the office finds the
-- kind offered before its first fly-tipping ticket opens.
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_service_one_of";--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_service_container_shape";--> statement-breakpoint
ALTER TABLE "wms"."pickup" DROP CONSTRAINT "pickup_place_exactly_one";--> statement-breakpoint
ALTER TABLE "wms"."ticket" DROP CONSTRAINT "ticket_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."ticket_sla" DROP CONSTRAINT "ticket_sla_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."ticket_team_default" DROP CONSTRAINT "ticket_team_default_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."ticket_type" DROP CONSTRAINT "ticket_type_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."ticket_kind_product" DROP CONSTRAINT "ticket_kind_product_ticket_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD COLUMN "location" geometry(Point, 4326);--> statement-breakpoint
ALTER TABLE "wms"."ticket" ADD COLUMN "location" geometry(Point, 4326);--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_location_shape" CHECK (("wms"."pickup"."service" in ('clear')) = ("wms"."pickup"."location" is not null));--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_location_valid" CHECK (extensions.st_isvalid("wms"."pickup"."location") and not extensions.st_isempty("wms"."pickup"."location") and extensions.st_xmin("wms"."pickup"."location") >= -180 and extensions.st_xmax("wms"."pickup"."location") <= 180 and extensions.st_ymin("wms"."pickup"."location") >= -90 and extensions.st_ymax("wms"."pickup"."location") <= 90);--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_one_of" CHECK ("wms"."pickup"."service" in ('empty', 'deliver', 'remove', 'swap', 'repair', 'wash', 'bulky', 'clear'));--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_service_container_shape" CHECK ("wms"."pickup"."service" in ('empty', 'bulky', 'clear') or "wms"."pickup"."container_id" is not null);--> statement-breakpoint
ALTER TABLE "wms"."pickup" ADD CONSTRAINT "pickup_place_exactly_one" CHECK (("wms"."pickup"."property_id" is not null)::int + ("wms"."pickup"."shared_collection_point_id" is not null)::int + ("wms"."pickup"."location" is not null)::int = 1);--> statement-breakpoint
ALTER TABLE "wms"."ticket" ADD CONSTRAINT "ticket_location_valid" CHECK (extensions.st_isvalid("wms"."ticket"."location") and not extensions.st_isempty("wms"."ticket"."location") and extensions.st_xmin("wms"."ticket"."location") >= -180 and extensions.st_xmax("wms"."ticket"."location") <= 180 and extensions.st_ymin("wms"."ticket"."location") >= -90 and extensions.st_ymax("wms"."ticket"."location") <= 90);--> statement-breakpoint
ALTER TABLE "wms"."ticket" ADD CONSTRAINT "ticket_kind_one_of" CHECK ("wms"."ticket"."kind" in ('missed-collection', 'overflow', 'access-issue', 'container-request', 'container-defect', 'proof-follow-up', 'complaint', 'reported-problem', 'rejected-command', 'internal-task', 'fly-tipping', 'other'));--> statement-breakpoint
ALTER TABLE "wms"."ticket_sla" ADD CONSTRAINT "ticket_sla_kind_one_of" CHECK ("wms"."ticket_sla"."kind" in ('missed-collection', 'overflow', 'access-issue', 'container-request', 'container-defect', 'proof-follow-up', 'complaint', 'reported-problem', 'rejected-command', 'internal-task', 'fly-tipping', 'other'));--> statement-breakpoint
ALTER TABLE "wms"."ticket_team_default" ADD CONSTRAINT "ticket_team_default_kind_one_of" CHECK ("wms"."ticket_team_default"."kind" in ('missed-collection', 'overflow', 'access-issue', 'container-request', 'container-defect', 'proof-follow-up', 'complaint', 'reported-problem', 'rejected-command', 'internal-task', 'fly-tipping', 'other'));--> statement-breakpoint
ALTER TABLE "wms"."ticket_type" ADD CONSTRAINT "ticket_type_kind_one_of" CHECK ("wms"."ticket_type"."kind" in ('missed-collection', 'overflow', 'access-issue', 'container-request', 'container-defect', 'proof-follow-up', 'complaint', 'reported-problem', 'rejected-command', 'internal-task', 'fly-tipping', 'other'));--> statement-breakpoint
ALTER TABLE "wms"."ticket_kind_product" ADD CONSTRAINT "ticket_kind_product_ticket_kind_one_of" CHECK ("wms"."ticket_kind_product"."ticket_kind" in ('missed-collection', 'overflow', 'access-issue', 'container-request', 'container-defect', 'proof-follow-up', 'complaint', 'reported-problem', 'rejected-command', 'internal-task', 'fly-tipping', 'other'));
--> statement-breakpoint
INSERT INTO "wms"."ticket_type" ("company_id", "kind", "name", "is_default") SELECT c."id", 'fly-tipping', 'Fly-tipping', true FROM "wms"."company" AS c ON CONFLICT DO NOTHING;
