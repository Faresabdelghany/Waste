"use client"

// /portal/tickets and /portal/tickets/:id (#383): the Tickets naming the
// signed-in Customer, newest first, and one with what the office wrote to them.
import Link from "next/link"
import { CaretRight } from "@phosphor-icons/react/dist/ssr"
import type { PortalTicket, PortalTicketDetail } from "@waste/contracts/portal"

import { PortalAnswer } from "@/components/portal/portal-shell"
import { usePortalRead } from "@/components/portal/use-portal-read"
import { get, listAll } from "@/lib/api/client"
import { PORTAL_PATH } from "@/lib/api/portal-session"
import { momentOf, ticketLine, ticketStanding } from "@/lib/portal/words"

export function PortalTickets() {
  const read = usePortalRead("tickets", (client) => listAll<PortalTicket>(client, "/portal/tickets"))
  return (
    <section className="space-y-3">
      <h1 className="text-base font-semibold">Your tickets</h1>
      <PortalAnswer read={read} reading="Reading your tickets…">
        {(tickets) =>
          tickets.length === 0 ? (
            <p className="text-sm text-muted-foreground">You have no tickets. When you report something to your waste company, you can follow it here.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <Link href={`${PORTAL_PATH}/tickets/${ticket.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{ticket.subject}</p>
                      <p className="text-sm text-muted-foreground">{ticketLine(ticket)}</p>
                    </div>
                    <span className="shrink-0 text-sm">{ticketStanding(ticket)}</span>
                    <CaretRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </PortalAnswer>
    </section>
  )
}

export function PortalTicketDetails({ ticketId }: { ticketId: string }) {
  const path = `/portal/tickets/${encodeURIComponent(ticketId)}`
  const read = usePortalRead(path, (client) => get<PortalTicketDetail>(client, path))
  return (
    <PortalAnswer read={read} reading="Reading your ticket…">
      {(ticket) => (
        <div className="space-y-8">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{ticket.subject}</h1>
            <p className="text-sm text-muted-foreground">{ticketLine(ticket)}</p>
            <p className="text-sm font-medium">{ticketStanding(ticket)}</p>
          </div>
          <section aria-labelledby="messages" className="space-y-3">
            <h2 id="messages" className="text-base font-semibold">
              Messages to you
            </h2>
            {ticket.messages.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody has written to you about this yet.</p>
            ) : (
              <ol className="divide-y divide-border rounded-lg border border-border">
                {ticket.messages.map((message) => (
                  <li key={message.id} className="space-y-1 px-4 py-3">
                    <p className="whitespace-pre-line text-sm">{message.body}</p>
                    <p className="text-xs text-muted-foreground">
                      <time dateTime={message.sentAt}>{momentOf(message.sentAt)}</time>
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </PortalAnswer>
  )
}
