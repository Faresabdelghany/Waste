---
status: accepted
date: 2026-09-17
---

# Container lifecycle consistency

A Container is one physical object that two contexts care about differently. Registry needs to know where it serves and under which Agreement. Resources needs to know whether it is in a Warehouse, in service, in maintenance, or retired, and every movement in between. Modelling that as two Container aggregates, or as one row with an editable status field beside a movements table, produces the same failure: the two answers to "where is container 123" eventually disagree.

We decided on one stable Container identity with two context-owned records around it. Registry owns the Container Service Placement, effective-dated, naming the property or shared collection point, agreement, product, and waste fraction. Resources owns the append-only Stock Movement ledger. Container Asset State is a projection of that ledger and is never independently writable; no API writes it. Lifecycle transitions are single domain commands. "Issue container into service" writes the Stock Movement and the Container Service Placement in one transaction; return, transfer, and retire mirror it. Either both records change or neither does.

## Considered options

- Two Container aggregates sharing an id. Rejected: no owner of the invariant.
- An editable `asset_state` column. Rejected: the first manual edit turns the ledger into fiction.

## Consequences

- "Where is container 123" is answered from Asset State plus the current Service Placement, and the two cannot conflict.
- Every UI action that moves a container maps to exactly one command, not to two independent form saves.

## Amendment, 2026-12-28: a placement names a Property alone

Shared Collection Points were removed with their whole feature on 2026-12-28 (`0138_shared_collection_points_removed`). A Container Service Placement names a Property, never a shared collection point, and always through a Subscription: the public placement at a point, which named no Subscription, went with them. The rest of this decision stands.

- "Issue container into service" always takes a Subscription, so every placement has an Agreement behind it.
- The placements, Subscriptions and stops that stood at a point were deleted by the migration, which refuses where an Invoice or a settlement line names a charge made at one.

## Amendment, 2026-12-28: a placement names its Property itself

Agreements and Subscriptions were removed with their whole feature on 2026-12-28 (`0141_agreements_removed`). A Container Service Placement names its Property, its waste fraction and its service frequency itself, and no Subscription stands between them. This replaces the amendment above where it says a placement is always through a Subscription. The rest of this decision stands.

- "Issue container into service" takes a Property, a waste fraction and, where the container is emptied on a schedule, a service frequency.
- Each placement kept the Property and the frequency its Subscription and Product gave it, written onto it by the migration.
