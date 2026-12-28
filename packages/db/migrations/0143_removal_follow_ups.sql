-- What the four removals before this one leave behind (2026-12-28). A stop's
-- time window is its property's access hours alone, so a Plan no longer warns
-- that they never meet an agreement's window: `windows-disjoint` leaves the
-- warnings and a stored one is cleared, since the disagreement it named is
-- gone. And three system roles are described by what their charters still
-- name; a description a company wrote itself is its own and stays. The
-- charters' grants need no statement: each removal deleted those on its own
-- modules, and no system role is given anything new.
--
-- Hand-written around drizzle-kit's two statements: the stored warnings
-- between the old check leaving and the new one arriving, and the
-- descriptions after.
ALTER TABLE "wms"."plan_stop" DROP CONSTRAINT "plan_stop_window_warning_one_of";
--> statement-breakpoint
UPDATE "wms"."plan_stop" SET "window_warning" = NULL WHERE "window_warning" = 'windows-disjoint';
--> statement-breakpoint
ALTER TABLE "wms"."plan_stop" ADD CONSTRAINT "plan_stop_window_warning_one_of" CHECK ("wms"."plan_stop"."window_warning" in ('window-unreachable'));
--> statement-breakpoint
UPDATE "wms"."role" SET "description" = 'Properties and tickets' WHERE "system" AND "key" = 'customer-service' AND "description" = 'Customers, properties, tickets, and communication';
--> statement-breakpoint
UPDATE "wms"."role" SET "description" = 'Properties, service providers, and reports' WHERE "system" AND "key" = 'finance-specialist' AND "description" = 'Prices, billing, invoices, and settlements';
--> statement-breakpoint
UPDATE "wms"."role" SET "description" = 'Service provider users, fleet, and routes' WHERE "system" AND "key" = 'service-provider-manager' AND "description" = 'Service provider users, fleet, routes, and settlements';
