-- A ticket's edit leaves its line in the history (#767): the patch of a
-- case's own fields appends an `edited` row, whose `changes` holds each field
-- it moved as `[before, after]`. A ticket is no audited table — its history
-- is this ledger — so before this an edit was recorded nowhere. The kind's
-- vocabulary and the kind's shape are dropped and added again in their new
-- spelling, every kind before `edited` carrying no `changes`; the rows already
-- written carry none, so both hold over them. The ledger's fence and revoke
-- stand as 0009 wrote them.
ALTER TABLE "wms"."ticket_event" DROP CONSTRAINT "ticket_event_kind_one_of";--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" DROP CONSTRAINT "ticket_event_kind_shape";--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" ADD COLUMN "changes" jsonb;--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" ADD CONSTRAINT "ticket_event_changes_shape" CHECK ("wms"."ticket_event"."changes" is null or jsonb_typeof("wms"."ticket_event"."changes") = 'object');--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" ADD CONSTRAINT "ticket_event_kind_one_of" CHECK ("wms"."ticket_event"."kind" in ('created', 'assigned', 'status-changed', 'comment', 'edited'));--> statement-breakpoint
ALTER TABLE "wms"."ticket_event" ADD CONSTRAINT "ticket_event_kind_shape" CHECK (case "wms"."ticket_event"."kind" when 'created' then "wms"."ticket_event"."body" is null and "wms"."ticket_event"."object_key" is null and "wms"."ticket_event"."changes" is null and "wms"."ticket_event"."visibility" = 'internal' and "wms"."ticket_event"."resolution" is null when 'assigned' then "wms"."ticket_event"."object_key" is null and "wms"."ticket_event"."changes" is null and "wms"."ticket_event"."visibility" = 'internal' and "wms"."ticket_event"."resolution" is null when 'status-changed' then "wms"."ticket_event"."object_key" is null and "wms"."ticket_event"."changes" is null and "wms"."ticket_event"."visibility" = 'internal' and ("wms"."ticket_event"."status" = 'completed') = ("wms"."ticket_event"."resolution" is not null) when 'comment' then "wms"."ticket_event"."body" is not null and "wms"."ticket_event"."changes" is null and "wms"."ticket_event"."resolution" is null when 'edited' then "wms"."ticket_event"."body" is null and "wms"."ticket_event"."object_key" is null and "wms"."ticket_event"."changes" is not null and "wms"."ticket_event"."visibility" = 'internal' and "wms"."ticket_event"."resolution" is null else false end);
