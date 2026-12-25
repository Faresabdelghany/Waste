import Image from "next/image"

import { CONTENT_FRAME } from "@/components/content-frame"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const ROWS = [0, 1, 2, 3, 4, 5, 6, 7]

/**
 * The office's frame with nothing in it: the brand, the sidebar's column and
 * the page's card where `OfficeShell` will draw them, part of each page's
 * prerendered HTML. The sign-in gate shows it until the session is read and
 * the page's code is in, in place of a blank screen. It says nothing of the
 * tenant, since it is drawn before anyone is known to be signed in, and is
 * hidden from assistive technology, which hears the page once there is one.
 */
export function ShellFrame() {
  return (
    <div aria-hidden="true" data-testid="shell-frame" className="flex min-h-svh w-full">
      <div className="glass glass-sidebar hidden w-64 shrink-0 flex-col text-sidebar-foreground md:flex">
        <div className="flex items-center gap-3 px-3 pb-2 pt-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary">
            <Image src="/logo-wrapper.png" alt="" width={16} height={16} />
          </div>
          <span className="text-sm font-semibold">Waste</span>
        </div>
        <div className="flex flex-col gap-3 px-3 py-3">
          {ROWS.map((row) => (
            <Skeleton key={row} className="h-5 bg-sidebar-accent" />
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-sidebar">
        <div className={cn("mx-2 my-2 flex flex-1 flex-col", CONTENT_FRAME)}>
          <div className="min-h-14 border-b border-border" />
          <div className="flex flex-col gap-3 p-4">
            {ROWS.map((row) => (
              <Skeleton key={row} className="h-9" />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
