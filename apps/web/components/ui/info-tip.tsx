"use client"

import { Info } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * A secondary explanation beside a title or a label, read on hover or focus
 * rather than printed under it: what a thing is, never how to fill it in. A
 * reason a field is held back, or a refusal, stays on the page.
 */
export function InfoTip({ about, children }: { about: string; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="unstyled" aria-label={`About ${about}`} className="ml-1.5 inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground">
          <Info className="size-4" aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm text-xs leading-5">{children}</TooltipContent>
    </Tooltip>
  )
}
