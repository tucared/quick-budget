"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import type { UserData } from "@/lib/types"

interface UserContextValue {
  user: UserData | null
}

const UserContext = createContext<UserContextValue | undefined>(undefined)

interface UserProviderProps {
  children: ReactNode
  initialUser: UserData | null
}

export function UserProvider({ children, initialUser }: UserProviderProps) {
  // Keeps the first user: `router.refresh()` passes a new object for the same
  // person, and effects that depend on `user` would run again: the expense form
  // would drop the category and currency just picked for the stored ones.
  const [value] = useState<UserContextValue>({ user: initialUser })

  return (
    <UserContext.Provider value={value}>
      {children}
    </UserContext.Provider>
  )
}

/**
 * Hook to access the current user's data including household ID
 * Must be used within a UserProvider
 */
export function useUser() {
  const context = useContext(UserContext)
  if (context === undefined) {
    throw new Error("useUser must be used within a UserProvider")
  }
  return context
}

/** The household's base and secondary currency. Defaults to EUR/BRL without a user. */
export function useCurrencies() {
  const { user } = useUser()
  return { baseCurrency: user?.baseCurrency ?? "EUR", secondaryCurrency: user?.secondaryCurrency ?? "BRL" }
}
