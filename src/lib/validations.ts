import { z } from "zod"
import { isValidIsoDate } from "@/lib/date-utils"
import { MAX_TYPED } from "@/lib/money"

// What an expense needs before it can be planned and saved. The amount is in cents.
export const expenseSchema = z.object({
  amount: z.number().int().positive("Enter an amount").max(MAX_TYPED, "Amount is too large"),
  categoryId: z.string().uuid("Pick a category"),
  date: z.string().refine(isValidIsoDate, "Invalid date"),
  description: z.string().max(500, "Description is too long"),
})
