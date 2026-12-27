-- A Company has a language of its own, and a Bulky Booking needs no Bulky
-- Schedule: it is made for a day a route runs on, so the schedule and the
-- product it was charged at are the older bookings' alone, and its area is
-- null where its place lies in none. The schedules stay, as the history the
-- older bookings name. The schedule and the product are null together
-- (`bulky_booking_schedule_shape`), which every row already present passes,
-- both having been NOT NULL until this file.
ALTER TABLE "wms"."bulky_booking" ALTER COLUMN "planning_area_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" ALTER COLUMN "schedule_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "wms"."bulky_booking" ADD CONSTRAINT "bulky_booking_schedule_shape" CHECK (("wms"."bulky_booking"."schedule_id" is null) = ("wms"."bulky_booking"."product_id" is null));--> statement-breakpoint
ALTER TABLE "wms"."company" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "wms"."company" ADD CONSTRAINT "company_language_shape" CHECK ("wms"."company"."language" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
--> statement-breakpoint
-- Hand-written from here on (migrations/README.md). A company whose projects
-- all share one language takes it; any other is the operator's to set.
UPDATE "wms"."company" AS c SET "language" = p."language"
  FROM (SELECT "company_id", min("language") AS "language" FROM "wms"."project" GROUP BY "company_id" HAVING count(DISTINCT "language") = 1) AS p
 WHERE p."company_id" = c."id";
--> statement-breakpoint
-- The operator's list answers the language too; a function's columns change
-- only by making it again, with its grants (0133).
DROP FUNCTION wms.platform_companies();
--> statement-breakpoint
CREATE FUNCTION wms.platform_companies() RETURNS TABLE (
  id uuid, created_at timestamptz, updated_at timestamptz, name text, legal_name text, registration_number text, country text, language text, status text,
  project_count integer, administrator_name text, administrator_email text, administrator_signed_in boolean
)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select c.id, c.created_at, c.updated_at, c.name, c.legal_name, c.registration_number, c.country, c.language, c.status,
         (select count(*)::integer from wms.project p where p.company_id = c.id),
         a.full_name, a.email, a.auth_user_id is not null
    from wms.company c
    left join wms.user_account a on a.company_id = c.id and a.primary_administrator
   where (select wms.writer_is_platform_operator())
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION wms.platform_companies() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION wms.platform_companies() TO wms_api;
