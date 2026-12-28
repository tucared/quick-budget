import { redirect } from "next/navigation"
import { CategoryOrder } from "@/components/category-order"
import { Page, PageHeader } from "@/components/ui/page"
import { getExpensesAndCategories, getServerUser } from "@/lib/server/data"

export default async function CategoryOrderPage() {
  const [user, { categories }] = await Promise.all([
    getServerUser(),
    getExpensesAndCategories({ mode: "recent", limit: 1 }),
  ])
  if (!user) redirect("/login")

  return (
    <Page>
      <PageHeader title="Order of categories" backTo="/settings" />
      <CategoryOrder initialCategories={categories} />
    </Page>
  )
}
