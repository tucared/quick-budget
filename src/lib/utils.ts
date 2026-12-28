import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// It must know our own text size, or it takes `text-big` for a color.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["big"] } } })

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
