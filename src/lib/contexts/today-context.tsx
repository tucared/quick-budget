"use client"

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { format, startOfTomorrow } from "date-fns"
import { TIME_ZONE_COOKIE } from "@/lib/date-utils"

const TodayContext = createContext<string | undefined>(undefined)

const deviceToday = () => format(new Date(), "yyyy-MM-dd")

/** Calls back at midnight, and when the app is in front again: a suspended phone runs no timers. */
function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>
  function check() {
    onChange()
    clearTimeout(timer)
    timer = setTimeout(check, startOfTomorrow().getTime() - Date.now())
  }
  check()
  document.addEventListener("visibilitychange", check)
  return () => {
    clearTimeout(timer)
    document.removeEventListener("visibilitychange", check)
  }
}

function saveTimeZone() {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  document.cookie = `${TIME_ZONE_COOKIE}=${timeZone}; path=/; max-age=31536000; samesite=lax`
}

/**
 * Tells the server the device's time zone, so that both agree on what day it is.
 * With no cookie yet or an old one the server can take another day, and the page may
 * briefly show the wrong month until it is rendered again: on a first visit, after
 * travelling, or after a week away on Safari, which keeps cookies set here no longer.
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
 * Renders again when the day changes.
 */
export function useToday(): string {
  const serverToday = useContext(TodayContext)
  if (serverToday === undefined) {
    throw new Error("useToday must be used within a TodayProvider")
  }
  return useSyncExternalStore(subscribe, deviceToday, () => serverToday)
}
