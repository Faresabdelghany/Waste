---
status: accepted
date: 2026-12-24
---

# The Platform Operator

Every signed-in caller until now belongs to one Company and reaches that Company alone. A Company could therefore be made only by the owner's script, `pnpm db:provision-company`, since no request could speak for a tenant that did not exist yet. The Settings screen that once added a Company kept it in the browser and went when the module moved to the API (#584). The owner wants to add Companies, and Projects inside any of them, in the app. #390 left that open as a security decision.

## Decision

**A Platform Operator is a User Account the owner has marked.** The mark is a row of `wms.platform_operator`. The account keeps its own Company, role and projects, and everything else in the app stays that Company's. The API's role may read the table and may not write it, so no route and no Company Administrator can make an operator. The owner writes it with `pnpm db:grant-operator` on a local database and with the `grant-operator` operation of `pilot-database.yml` on the Pilot. The mark is read on every request, so taking it away counts from the next one.

**Operators have a door of their own, `operatorDoor` (`apps/api/src/auth/operator.ts`), over `/platform/companies`.** It makes the office guard's checks and then asks for the mark. It asks no grant, because a role is a Company's and no Company decides who runs the platform. An API Client never passes.

**The tenant fence stays.** A write opens its transaction fenced to the one Company the path names, as `wms_api`, under the same row-level security as that Company's own requests. Only two questions cross companies: the list of Companies, and whether an address already has an open Invitation. Each is a `SECURITY DEFINER` function that asks the database itself whether the transaction's writer is an operator.

**An operator reaches a Company's identity and its Projects, nothing else.** Customers, routes, invoices and accounts of another Company stay out of reach.

## Considered options

- **Any Company Administrator adds Companies.** A customer's administrator could then create tenants. Rejected.
- **A grant in the role matrix.** Roles are edited by each Company, so a Company could grant it to itself. Rejected.
- **A database role that bypasses row-level security, as the worker has.** One forgotten filter would then reach every tenant's rows. Rejected.

## Consequences

- A change an operator makes is in the other Company's audit log under the operator's account id. That Company has no such account, so its history shows the change without a name.
- Adding a Company still sends no e-mail and makes no Login. Its administrator can sign in once the owner has made a Login for the address (#390).
- A Company starts `onboarding`. Nothing in the app moves it to `active` yet.
