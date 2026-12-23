import type { Icon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"

/** The menu icons' colours, `--icon-*` in app/globals.css: they name an area, the same in every theme, and never a status. */
export type IconTone = "violet" | "red" | "teal" | "blue" | "amber" | "pink" | "cyan" | "indigo" | "green" | "slate"

const TONE_CLASS: Record<IconTone, string> = {
  violet: "bg-icon-violet",
  red: "bg-icon-red",
  teal: "bg-icon-teal",
  blue: "bg-icon-blue",
  amber: "bg-icon-amber",
  pink: "bg-icon-pink",
  cyan: "bg-icon-cyan",
  indigo: "bg-icon-indigo",
  green: "bg-icon-green",
  slate: "bg-icon-slate",
}

/** What a menu draws an area with: its symbol and the colour it stands on. */
export type AreaIcon = { icon: Icon; tone: IconTone }

/** An area's icon in a menu: a filled white symbol on a solid tile, larger where the sidebar shows its icons alone. */
export function IconTile({ icon: Symbol, tone, className }: AreaIcon & { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-[7px] text-white group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:rounded-[10px]",
        TONE_CLASS[tone],
        className,
      )}
    >
      <Symbol weight="fill" className="size-4 group-data-[collapsible=icon]:size-[18px]" />
    </span>
  )
}
