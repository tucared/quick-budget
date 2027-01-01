"use client"

import { Fragment, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp } from "lucide-react"
import { createClient } from "@/lib/supabase"
import { sharedTileCount } from "@/lib/category-order"
import { fetchCategories } from "@/lib/client/data"
import { useUser } from "@/lib/contexts/user-context"
import { getErrorMessage } from "@/lib/error-handler"
import { useSaveError } from "@/lib/hooks/use-save-error"
import type { Category } from "@/lib/types"
import { FormError } from "@/components/form-error"
import { ViewFooter } from "@/components/view-footer"
import { ViewHeader } from "@/components/view-header"
import { Button } from "@/components/ui/button"

interface EditCategoryOrderViewProps {
  householdId: string
  onBack: () => void
}

/** Sets the category order. It loads the categories itself, so that the form starts from the newest. */
export function EditCategoryOrderView({ householdId, onBack }: EditCategoryOrderViewProps) {
  const { user } = useUser()
  const userId = user?.id
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    fetchCategories(createClient(), userId).then(({ data, error: failed }) => {
      if (data) setCategories(data)
      else setError(getErrorMessage(failed))
    })
  }, [userId])

  return (
    <>
      <ViewHeader title="Categories" onBack={onBack} />
      <FormError>{error}</FormError>
      {categories ? (
        <OrderForm
          // The Tricount category can't be picked in the expense form, and stays last.
          initial={categories.filter((c) => !c.exclude_from_budget_total && !c.isTricount)}
          tileCount={sharedTileCount(categories, userId)}
          householdId={householdId}
          onBack={onBack}
        />
      ) : (
        !error && <p className="text-sm text-center py-8 text-muted-foreground">Loading…</p>
      )}
    </>
  )
}

interface OrderFormProps extends EditCategoryOrderViewProps {
  initial: Category[]
  /** How many of them get a tile in the expense form. */
  tileCount: number
}

function OrderForm({ initial, tileCount, householdId, onBack }: OrderFormProps) {
  const router = useRouter()
  const [categories, setCategories] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useSaveError()

  function move(from: number, to: number) {
    const moved = categories.toSpliced(from, 1).toSpliced(to, 0, categories[from])
    setCategories(moved)
  }

  async function save() {
    setSaving(true)
    setError("")
    const { error: failed } = await createClient().rpc("save_category_order", {
      p_household_id: householdId,
      p_category_ids: categories.map((c) => c.id),
    })
    if (failed) {
      setError(getErrorMessage(failed))
      setSaving(false)
    } else {
      // Drops the pages Next kept: they have the old order.
      router.refresh()
      onBack()
    }
  }

  return (
    <>
      <FormError>{error}</FormError>
      <div className="space-y-2">
        {categories.map((category, i) => (
          <Fragment key={category.id}>
            {i === tileCount && (
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="flex-1 border-t" />
                Under “…” in the expense form
                <span className="flex-1 border-t" />
              </div>
            )}
            <div className="h-12 flex items-center gap-2 pl-2.5 pr-1 rounded-md border bg-card">
              <span className="w-5 shrink-0 text-center text-base">{category.icon}</span>
              <span className="text-sm font-medium truncate flex-1 min-w-0">{category.name}</span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => move(i, i - 1)}
                disabled={saving || i === 0}
                aria-label={`Move ${category.name} up`}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => move(i, i + 1)}
                disabled={saving || i === categories.length - 1}
                aria-label={`Move ${category.name} down`}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
            </div>
          </Fragment>
        ))}
      </div>
      <ViewFooter>
        <Button className="w-full h-11 text-base font-semibold" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save order"}
        </Button>
      </ViewFooter>
    </>
  )
}
