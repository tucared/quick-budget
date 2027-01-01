// Error handling utilities for consistent error messages
//
// Convention — three layers, three patterns:
//
// SERVER LAYER (src/lib/server/data.ts): Silent fallback. On error, log with
// console.error and return [] or null. The page renders with empty data rather
// than crashing. This is intentional for a household app where a transient DB
// error should degrade gracefully rather than show an error page. Exceptions, where
// a fallback leads to wrong data being saved: getBudgetAndAllowanceSummary throws,
// because the budget editor would open with zeros and the member would type a new
// budget over the one there is, and getServerUser throws without the household's currencies.
//
// CLIENT DATA LAYER (src/lib/client/data.ts): Pass-through. Return the raw
// { data, error } tuple from Supabase unchanged. Callers (e.g.
// budget-page-content.tsx) are responsible for checking .error and calling
// getErrorMessage() before surfacing it to the user. Do not swallow errors
// here — the consumer decides what to do with them.
//
// MUTATION LAYER (dialogs and forms): Surface immediately. Destructure
// { error } from the Supabase call, then: if (error) { setError(getErrorMessage(error)); return }.
// Always use getErrorMessage() — never hardcode strings or bypass it in catch
// blocks. Keep the dialog/form open on error so the user can retry.

type ErrorType = "auth" | "validation" | "network" | "database" | "unknown"

interface AppError {
  type: ErrorType
  message: string
  originalError?: unknown
}

function handleSupabaseError(error: unknown): AppError {
  if (!error) {
    return {
      type: "unknown",
      message: "An unexpected error occurred",
      originalError: error,
    }
  }

  // Supabase errors have a specific structure
  if (typeof error === "object" && error !== null) {
    const err = error as { message?: string; code?: string; hint?: string }

    // Auth errors
    if (err.code === "PGRST301" || err.message?.includes("JWT")) {
      return {
        type: "auth",
        message: "Your session has expired. Please log in again.",
        originalError: error,
      }
    }

    // save_expense refuses to edit a synced expense
    if (err.message?.includes("Synced expense")) {
      return {
        type: "validation",
        message: "This expense is synced from Tricount. Change it there.",
        originalError: error,
      }
    }

    // Row-level security errors
    if (err.code === "42501" || err.message?.includes("permission denied")) {
      return {
        type: "auth",
        message: "You don't have permission to perform this action.",
        originalError: error,
      }
    }

    // Foreign key constraint violations
    if (err.code === "23503" || err.message?.includes("foreign key")) {
      return {
        type: "validation",
        message: "Invalid reference. Please check your selections.",
        originalError: error,
      }
    }

    // Unique constraint violations
    if (err.code === "23505" || err.message?.includes("duplicate key")) {
      return {
        type: "validation",
        message: "This entry already exists.",
        originalError: error,
      }
    }

    // PostgREST single() errors — both 0 rows and multiple rows use PGRST116.
    // P0002: a row that save_expense should update is gone.
    if (err.code === "PGRST116" || err.code === "P0002" || err.message?.includes("0 rows") || err.message?.includes("more than one row")) {
      const isMultiple = err.message?.includes("more than one row")
      return {
        type: "database",
        message: isMultiple
          ? "Multiple records found when expecting one."
          : "The requested data was not found.",
        originalError: error,
      }
    }

    // Network errors
    if (err.message?.includes("fetch") || err.message?.includes("network")) {
      return {
        type: "network",
        message: "Network error. Please check your connection and try again.",
        originalError: error,
      }
    }

    // Fallback for other database errors - use generic message for security
    if (err.message) {
      return {
        type: "database",
        message: "A database error occurred. Please try again or contact support if the issue persists.",
        originalError: error,
      }
    }
  }

  // Fallback for unknown error types
  return {
    type: "unknown",
    message: "An unexpected error occurred. Please try again.",
    originalError: error,
  }
}

/**
 * Logs error to console in development, could be extended to send to error tracking service
 */
function logError(error: AppError): void {
  if (process.env.NODE_ENV === "development") {
    console.error(`[${error.type.toUpperCase()}]`, error.message, error.originalError)
  }
  // In production, you could send to an error tracking service like Sentry
}

/**
 * Handles an error and returns a user-friendly message
 */
export function getErrorMessage(error: unknown): string {
  const appError = handleSupabaseError(error)
  logError(appError)
  return appError.message
}
