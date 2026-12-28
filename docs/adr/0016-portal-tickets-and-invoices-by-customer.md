---
status: deprecated
date: 2026-12-25
---

# A portal customer's Tickets and Invoices are fenced by the Customer

*Deprecated 2026-12-28: the portal door this fences (ADR-0013) was removed, with the Customers and the Invoices it speaks of.*

ADR-0013 fences everything the citizen portal reads by the Property's parties: a customer sees a Property they are a party to today, and every later read was to stand behind the same condition. Building those reads (#383) showed that this is wrong for two of them. A Property often has several parties at once, an owner and a tenant for example. A Ticket or an Invoice belongs to one of them.

## Decision

**What stands at a Property is fenced by the Property.** Its containers and its Collection Days are read behind `reachesProperty`, as ADR-0013 has it. Every party sees them, whoever's Subscription they serve, and a customer who has moved out does not.

**A Ticket and an Invoice are fenced by the Customer they name.** A Ticket is read by the Customer it names (`ticket.customer_id`), and an Invoice by its payer (`invoice.customer_id`). Being a party to the same Property gives neither. A customer who has moved out keeps their own Invoices and Tickets, but a Ticket no longer names a Property they cannot see today.

**A Ticket is told, not shown.** The customer reads its subject, its kind, where it stands and the comments written for the customer. The description, the history, the assignee and the office's own notes are left out. A Ticket of a kind that is the office's own work (a proof followed up, a problem or a command from the driver's phone, an internal task) shows only once the office has written to the customer on it.

The rest of ADR-0013 stands.

## Considered options

- **Every read behind the Property's parties, as ADR-0013 says.** An owner would read their tenant's bills and complaints, and a new tenant the last one's. A customer who moved out would lose the invoices they still owe. Rejected.
- **Both conditions together: the Customer named, at a Property they are a party to today.** It also hides the invoices of a home they have left, and a Ticket that names no Property at all. Rejected.

## Consequences

- A Ticket that names a Property and no Customer is seen by nobody in the portal. The office names the Customer on a Ticket for them to follow it.
- The subject of a Ticket naming a Customer is text that customer reads.
