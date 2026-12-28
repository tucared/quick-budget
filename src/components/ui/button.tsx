import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md transition-colors disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Saves something. At most one on a screen. */
        default:
          "border border-foreground bg-foreground font-medium text-background hover:bg-foreground/85 disabled:border-border disabled:bg-transparent disabled:text-muted-foreground",
        /** Opens something, or steps away from it. */
        outline:
          "border border-muted-foreground bg-transparent font-medium hover:bg-muted disabled:border-border disabled:text-muted-foreground",
        /** Only text or an icon. */
        ghost: "hover:bg-muted disabled:text-muted-foreground",
      },
      size: {
        default: "h-12 px-4",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
