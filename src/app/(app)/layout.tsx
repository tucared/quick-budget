import { getServerUser } from "@/lib/server/data"
import { getToday } from "@/lib/server/today"
import { TodayProvider } from "@/lib/contexts/today-context"
import AppLayoutClient from "./app-layout-client"

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, today] = await Promise.all([getServerUser(), getToday()])

  return (
    <TodayProvider serverToday={today}>
      <AppLayoutClient initialUser={user}>
        {children}
      </AppLayoutClient>
    </TodayProvider>
  )
}
