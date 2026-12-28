"use client"

import { useRef, type ReactNode } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { ChevronLeft, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Emoji } from "@/components/ui/row"

interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  icon?: string
  /** For a step inside the sheet: shows an arrow to go back. */
  onBack?: () => void
  /** Stays in view while the rest scrolls. */
  footer?: ReactNode
  children: ReactNode
}

/**
 * The one kind of dialog: it comes up from the bottom, where a thumb is.
 *
 * Its bottom is the bottom of what is visible, so it stays above a phone's
 * keyboard: use-keyboard-visible.ts measures it, as Safari ignores dvh there.
 */
export function Sheet({ open, onOpenChange, title, icon, onBack, footer, children }: SheetProps) {
  const opener = useRef<Element | null>(null)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          // Radix gives the focus back to its own Trigger, and a sheet has none.
          onOpenAutoFocus={() => { opener.current = document.activeElement }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus()
          }}
          style={{ top: "var(--visible-bottom, 100dvh)", maxHeight: "calc(var(--visible-vh, 100dvh) * 0.92)" }}
          className="fixed inset-x-0 z-50 mx-auto w-full max-w-md -translate-y-full outline-hidden"
        >
          <div
            style={{ maxHeight: "inherit" }}
            className="flex flex-col rounded-t-md bg-background"
          >
            <div className="flex h-12 shrink-0 items-center gap-2 pr-0.5 pl-4">
              {onBack && (
                <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back" className="-mr-2 -ml-3.5">
                  <ChevronLeft />
                </Button>
              )}
              {icon && <Emoji>{icon}</Emoji>}
              <Dialog.Title className="min-w-0 flex-1 truncate font-medium">{title}</Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Close">
                  <X />
                </Button>
              </Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
            {footer && <div className="flex shrink-0 gap-2 p-4 pt-3 *:flex-1">{footer}</div>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
