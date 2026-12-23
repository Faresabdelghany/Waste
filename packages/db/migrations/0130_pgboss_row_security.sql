-- Row-level security on the drizzle journal and pg-boss's tables, and a pinned
-- search path on pg-boss's functions: run by hand on the Pilot on 2026-12-16,
-- kept here so every database has them. Every statement may run
-- again over a database that already carries it, and passes over a table or a
-- function that is not there.
--
-- The owner and `wms_worker` (BYPASSRLS) are not held by these tables'
-- row-level security.
ALTER TABLE IF EXISTS drizzle.__drizzle_migrations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The two dated tables are partitions of `queue_stats` the Pilot's migration
-- made on its own day; another database has other dates, or none.
ALTER TABLE IF EXISTS pgboss.version ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.queue ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.schedule ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.subscription ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.bam ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.job ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.job_common ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.warning ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.queue_stats ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.queue_stats_20260929 ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.queue_stats_20260930 ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE IF EXISTS pgboss.job_dependency ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- `wms_api` bypasses nothing, and it sends jobs and reads whether one is held
-- (src/jobs.ts): without a policy it would see no queue and every send would
-- fail. This keeps the access 0011's grants gave it, and gives no other role any.
DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['version', 'queue', 'schedule', 'subscription', 'bam', 'job', 'job_common', 'warning', 'queue_stats', 'job_dependency'] LOOP
    IF to_regclass('pgboss.' || name) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON pgboss.%I', name || '_api_access', name);
      EXECUTE format('CREATE POLICY %I ON pgboss.%I AS PERMISSIVE FOR ALL TO wms_api USING (true) WITH CHECK (true)', name || '_api_access', name);
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
-- Postgres has no ALTER FUNCTION IF EXISTS, so each is looked up first. The two
-- wms functions were given a search path on the Pilot by hand too, and it is
-- taken off again: their BEGIN ATOMIC bodies bind names at creation, and a SQL
-- function with a SET clause never inlines (0001).
DO $$
DECLARE
  signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY['wms.uuidv7()', 'wms.current_company_id()'] LOOP
    IF to_regprocedure(signature) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s RESET search_path', to_regprocedure(signature));
    END IF;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY[
    'pgboss.job_now()',
    'pgboss.job_table_format(text, text)',
    'pgboss.job_table_run(text, text, text)',
    'pgboss.job_table_run_async(text, integer, text, text, text)',
    'pgboss.create_queue(text, jsonb)',
    'pgboss.delete_queue(text)'
  ] LOOP
    IF to_regprocedure(signature) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, pgboss', to_regprocedure(signature));
    END IF;
  END LOOP;
END
$$;
