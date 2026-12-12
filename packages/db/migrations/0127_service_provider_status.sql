-- A Service Provider's standing with the company (#739): `active` or
-- `inactive`, over the domain's tuple (`SERVICE_PROVIDER_STATUSES`), moved by
-- the API's `POST /service-providers/:id/deactivate` and `/reactivate`. The
-- column is added with its default in one statement, so every provider
-- written before it is `active`, as each was; nothing else changes, and the
-- table's fence, trigger and audit trail stand as 0002 wrote them.
ALTER TABLE "wms"."service_provider" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "wms"."service_provider" ADD CONSTRAINT "service_provider_status_one_of" CHECK ("wms"."service_provider"."status" in ('active', 'inactive'));