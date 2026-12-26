import { cache } from "react"
import { cookies } from "next/headers"
import { TIME_ZONE_COOKIE, todayIn } from "@/lib/date-utils"

/** The day it is for the person, "yyyy-MM-dd". In components, use useToday. */
export const getToday = cache(async () => todayIn((await cookies()).get(TIME_ZONE_COOKIE)?.value))
