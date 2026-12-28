-- Right-sizing removed (2026-12-28): the proposals go the way the Leads and
-- Quotations went in 0135, with everything that existed only for them: the
-- table `right_sizing_proposal`, the grants on `customers.right-sizing`, and
-- the nightly run's queue `customers.propose-right-sizing` with its schedule
-- and its jobs. The owner's decision is that what the feature held is deleted
-- with it, so the table is dropped with its rows (its fence, triggers, audit
-- trigger and indexes go with it) and no guard refuses: a proposal was a
-- suggestion and the office's answer to it, and nothing was invoiced from
-- one. What an approval made stays as it is: the subscription that ended on
-- the day and the one replacing it from there. The Fill Estimates the
-- proposals read stay on their stops.
--
-- Hand-written around drizzle-kit's one drop: the grants on the module and
-- the queue before it (deleting the queue takes its jobs, and its schedule
-- by the schedule's own cascade), and the audit trail of the table after.
DELETE FROM "wms"."role_grant" WHERE "module_key" = 'customers.right-sizing';
--> statement-breakpoint
SELECT "pgboss".delete_queue("name") FROM "pgboss"."queue" WHERE "name" = 'customers.propose-right-sizing';
--> statement-breakpoint
DROP TABLE "wms"."right_sizing_proposal" CASCADE;
--> statement-breakpoint
DELETE FROM "wms"."audit_event" WHERE "table_name" = 'right_sizing_proposal' OR "parent_table" = 'right_sizing_proposal';
