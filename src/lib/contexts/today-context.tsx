"use client"

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { format } from "date-fns"
import { TIME_ZONE_COOKIE } from "@/lib/date-utils"

const TodayContext = createContext("")

const deviceToday = () => format(new Date(), "yyyy-MM-dd")
const subscribe = () => () => {}

function saveTimeZone() {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  document.cookie = `${TIME_ZONE_COOKIE}=${timeZone}; path=/; max-age=31536000; samesite=lax`
}

/**
 * Tells the server the device's time zone, so that both agree on what day it is.
 * On a first visit, or the first one after travelling, the server could not know:
 * if it took another day, it renders the page once more.
 */
export function TodayProvider({ serverToday, children }: { serverToday: string; children: ReactNode }) {
  const router = useRouter()

  useEffect(() => {
    saveTimeZone()
    if (deviceToday() !== serverToday) router.refresh()
    // A phone keeps the app open during a flight: no page load tells it apart.
    document.addEventListener("visibilitychange", saveTimeZone)
    return () => document.removeEventListener("visibilitychange", saveTimeZone)
  }, [serverToday, router])

  return <TodayContext.Provider value={serverToday}>{children}</TodayContext.Provider>
}

/**
 * The day it is for the person, "yyyy-MM-dd": the device's clock decides. While
 * hydrating it is the server's answer, so that the first render matches its HTML.
 * Read again on every render, but midnight itself renders nothing.
 */
export function useToday(): string {
  const serverToday = useContext(TodayContext)
  return useSyncExternalStore(subscribe, deviceToday, () => serverToday)
}
