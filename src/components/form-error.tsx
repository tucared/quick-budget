/** The error on top of a view's form. */
export function FormError({ children }: { children: string }) {
  if (!children) return null
  return <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{children}</div>
}
