import { PortalTicketDetails } from "@/components/portal/portal-tickets"

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export default async function PortalTicketDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <PortalTicketDetails key={id} ticketId={id} />
}
