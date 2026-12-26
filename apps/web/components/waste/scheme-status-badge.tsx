import { StatusBadge } from "@/components/ui/status-badge"
import { recordStatusTone } from "@/components/platform/business-record-views"
import { shownSchemeStatus } from "@/lib/prototype/route-schemes/lifecycle"
import { cn } from "@/lib/utils"

/** A scheme's one status (`shownSchemeStatus`): its lifecycle status, or Attention while it has live warnings, which are the badge's title. */
export function SchemeStatusBadge({ status, warnings, className }: { status: string; warnings?: readonly string[]; className?: string }) {
  const shown = shownSchemeStatus(status, warnings)
  return (
    <StatusBadge tone={recordStatusTone(shown)} title={shown === status ? undefined : warnings?.join("\n")} className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", className)}>
      {shown}
    </StatusBadge>
  )
}
