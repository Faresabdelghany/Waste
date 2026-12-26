// Collection days as a list, a line per date: the public calendar's pages and
// the portal's property page draw it alike. The fractions are the office's own
// words, marked with the project's language where the page knows it.
import { Badge } from "@/components/ui/badge"
import { dayLabelOf, type CalendarDate } from "@/lib/public/collection-days"
import { COLLECTION_DAYS_COPY as COPY } from "@/lib/public/collection-days-copy"
import { cn } from "@/lib/utils"

export function DateList({ dates, language, className }: { dates: CalendarDate[]; language?: string; className?: string }) {
  return (
    <ul className={cn("divide-y divide-border rounded-lg border border-border bg-card text-card-foreground print:rounded-none print:border-black/30", className)}>
      {dates.map((date) => (
        <li key={date.date} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-6 print:flex-row print:gap-6 print:py-1.5">
          <p className="w-48 shrink-0 text-sm font-medium">
            <time dateTime={date.date}>{dayLabelOf(date.date)}</time>
          </p>
          <div className="space-y-1.5">
            {date.collections.map((collection, index) => (
              <div key={`${collection.serviceDate}-${index}`} className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {collection.status === "skipped" && <span className="text-sm font-medium text-destructive-foreground">{COPY.skipped}:</span>}
                  {collection.fractions.map((fraction) => (
                    <Badge key={fraction} lang={language} variant={collection.status === "skipped" ? "outline" : "secondary"} className={cn("text-sm print:border-black/40", collection.status === "skipped" && "line-through")}>
                      {fraction}
                    </Badge>
                  ))}
                </div>
                {collection.note !== null && <p className="text-xs text-muted-foreground">{collection.note}</p>}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}
