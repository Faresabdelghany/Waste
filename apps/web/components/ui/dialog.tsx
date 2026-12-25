"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import { type PanelDock, useDockHost, useOpenDock } from "@/components/ui/panel-dock"
import { cn } from "@/lib/utils"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/40 backdrop-blur-sm",
        className
      )}
      {...props}
    />
  )
}

// A form's corners: the window's are its own, its buttons take the fields', and the boxes inside it one step up. A
// Button is matched by its `data-variant` and `data-size`, as in page-layout.tsx.
const FORM_CORNERS = cn(
  "[&_[data-variant][data-size]]:rounded-field",
  "[&_:is(div,section,ul,fieldset,label,p):is(.rounded-md,.rounded-lg,.rounded-xl)]:rounded-2xl",
)

type LayerProps = {
  /** Drawn in the middle of the screen whatever is open beneath: the search palette, and a surface that is a dock itself. */
  floats: boolean
}

/** The dimmed page behind a dialog; nothing more is dimmed where the dialog stands in a panel that dimmed it already. */
function DialogBackdrop({ floats, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay> & LayerProps) {
  const dock = useOpenDock(floats)
  return <DialogOverlay className={dock === null ? undefined : "bg-transparent backdrop-blur-none"} {...props} />
}

// Mounted only while the dialog is open, as Radix mounts a portal's children: that is what lets it take the open dock once.
function DialogWindow({
  className,
  children,
  floats,
  dock: hosted,
  style,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & LayerProps & { dock?: PanelDock }) {
  const docked = useOpenDock(floats)
  const own = React.useRef<HTMLDivElement | null>(null)
  useDockHost(hosted, own)
  const refs = React.useCallback(
    (node: HTMLDivElement | null) => {
      own.current = node
      if (typeof ref === "function") return ref(node)
      if (ref) ref.current = node
    },
    [ref],
  )
  return (
      <DialogPrimitive.Content
        ref={refs}
        data-slot="dialog-content"
        data-docked={docked === null ? undefined : ""}
        // Solid, never glass: a form reads on the canvas's own colour, not on the dimmed page behind it.
        // Never taller than the screen, and scrolling inside itself: the page behind is locked while it is open, so a
        // form longer than a phone's screen would otherwise leave its title and its buttons out of reach. A dialog
        // passing its own max-h or overflow (an inner scroll area, overflow-hidden) replaces these through cn.
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-4xl border p-6 shadow-lg duration-200 outline-none sm:max-w-lg",
          FORM_CORNERS,
          className,
          docked !== null && ["rounded-none border-0 shadow-none", docked.className],
        )}
        // Over the panel's own area: its place and height are the panel's, whatever the dialog asks for when it floats.
        style={docked === null ? style : { ...style, left: "auto", maxHeight: "none", translate: "none", alignContent: "start", ...docked.style }}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
  )
}

function DialogContent({
  children,
  showCloseButton = true,
  floats = false,
  dock,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  floats?: boolean
  /** Where the dialogs opened from this one are drawn, for a window that stands as a record's panel does. */
  dock?: PanelDock
}) {
  const stays = floats || dock !== undefined
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogBackdrop floats={stays} />
      <DialogWindow floats={stays} dock={dock} {...props}>
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogWindow>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
