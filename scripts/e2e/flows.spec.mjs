// The standard flows. Dev is shared, so every test checks and removes only its own
// rows, never a household total that someone else's expense would change.
import { randomInt, randomUUID } from "node:crypto"
import process from "node:process"
import { test as base, expect } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

const USER = { email: "user1@example.com", password: "password1" }

/** Fails the test on a database error. */
async function ok(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message, { cause: error })
  return data
}

const test = base.extend({
  // Signs in through the form, and gives that session to every test.
  signedIn: [
    async ({ browser }, provide, { project }) => {
      const page = await browser.newPage({ baseURL: project.use.baseURL, viewport: project.use.viewport })
      await page.goto("/login")
      await page.getByRole("button", { name: "Use password instead" }).click()
      await page.getByLabel("Email").fill(USER.email)
      await page.getByLabel("Password").fill(USER.password)
      await page.getByRole("button", { name: "Log In" }).click()
      await expect(page.getByRole("button", { name: "Save Expense" })).toBeVisible({ timeout: 60_000 })
      const state = await page.context().storageState()
      await page.close()
      // Not the localStorage: the form remembers the last category and currency there.
      await provide({ cookies: state.cookies, origins: [] })
    },
    { scope: "worker", timeout: 120_000 },
  ],
  storageState: ({ signedIn }, provide) => provide(signedIn),

  // The database as user1, to prepare and clean up.
  db: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
    async ({}, provide) => {
      const db = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
        { auth: { persistSession: false } }
      )
      await ok(db.auth.signInWithPassword(USER))
      await provide(db)
      await db.auth.signOut({ scope: "local" })
    },
    { scope: "worker" },
  ],

  // A description no other expense has. What was saved under it is deleted, also when the test fails.
  description: async ({ page, db }, provide) => {
    const description = `e2e ${randomUUID().slice(0, 8)}`
    await provide(description)
    await page.close() // before deleting, so that it can't save anything after
    await ok(db.from("expenses").delete().eq("description", description))
  },
})

async function addExpense(page, { digits, currency, category, description }) {
  await page.goto("/expenses")
  await page.getByRole("group", { name: "Category" }).getByRole("button", { name: category, exact: true }).click()
  if (currency) await page.getByRole("button", { name: currency, exact: true }).click()
  await page.getByLabel("Amount", { exact: true }).fill(digits)
  await page.getByPlaceholder("Expense description").fill(description)
  await page.getByRole("button", { name: "Save Expense" }).click()
  await expect(page.getByRole("button", { name: "Saved!" })).toBeVisible()
}

const expenseCard = (page, description) => page.locator(".group", { hasText: description })

const savedRows = (db, description) =>
  ok(
    db
      .from("expenses")
      .select("amount, currency, converted_amount, split_group_id, categories(name)")
      .eq("description", description)
      .order("converted_amount", { ascending: false })
  )

test("Sign in, and see this month's budget", async ({ page }) => {
  await page.goto("/budget")
  await expect(page.getByText("Remaining this month")).toBeVisible()
  await expect(page.getByRole("button", { name: /Groceries/ })).toBeVisible()
})

test("Expense in the base currency, in the list and in its category", async ({ page, db, description }) => {
  await addExpense(page, { digits: "1234", category: "Groceries", description })
  await expect(expenseCard(page, description)).toContainText("€12,34")
  expect(await savedRows(db, description)).toMatchObject([
    { amount: 12.34, currency: "EUR", converted_amount: 12.34, categories: { name: "Groceries" } },
  ])

  await page.goto("/budget")
  await page.getByRole("button", { name: /Groceries/ }).click()
  await expect(page.getByRole("heading", { name: /Groceries/ })).toBeVisible()
  await expect(expenseCard(page, description)).toBeVisible()
})

test("Expense in the secondary currency is converted", async ({ page, db, description }) => {
  await page.route("**/api/exchange-rates?*", (route) => {
    const base = new URL(route.request().url()).searchParams.get("base")
    return route.fulfill({ json: { base, rate: 0.2 } })
  })
  await addExpense(page, { digits: "5000", currency: "BRL", category: "Groceries", description })
  const card = expenseCard(page, description)
  await expect(card).toContainText("€10,00")
  await expect(card).toContainText("R$50,00")
  expect(await savedRows(db, description)).toMatchObject([{ amount: 50, currency: "BRL", converted_amount: 10 }])
})

test("Expense above the cap overflows to an allowance", async ({ page, db, description }) => {
  const [{ cap_amount: cap }] = await ok(db.from("categories").select("cap_amount").eq("name", "Dining Out"))
  expect(cap, "the seeded cap of Dining Out").toBe(10)

  await addExpense(page, { digits: "2550", category: "Dining Out", description })
  const card = expenseCard(page, description)
  await expect(card).toContainText("€25,50")
  await expect(card.getByRole("img", { name: /Split with .*Allowance/ })).toBeVisible()

  const [overflow, capped] = await savedRows(db, description)
  expect(capped).toMatchObject({ converted_amount: 10, categories: { name: "Dining Out" } })
  expect(overflow).toMatchObject({ converted_amount: 15.5, categories: { name: expect.stringContaining("Allowance") } })
  expect(capped.split_group_id).toBeTruthy()
  expect(overflow.split_group_id).toBe(capped.split_group_id)
})

// Money moves only in the current month, whose budget others on Dev are using. So
// this prepares a month long ago, and sets the browser's clock to it. Not a
// future one: the browser would take the session for expired.
const rebalanceTest = test.extend({
  month: async ({ page, db }, provide) => {
    const month = `${randomInt(1950, 2000)}-${String(randomInt(1, 12)).padStart(2, "0")}`
    const budget_month = `${month}-01`
    const categories = await ok(
      db.from("categories").select("id, name, household_id").in("name", ["Groceries", "Dining Out", "User One Allowance"])
    )
    const [{ household_id }] = categories
    const id = (name) => categories.find((c) => c.name === name).id
    await ok(
      db.rpc("save_budget", {
        p_household_id: household_id,
        p_budget_month: budget_month,
        p_allocations: [
          { category_id: id("Groceries"), amount: 100 },
          { category_id: id("Dining Out"), amount: 20 },
          { category_id: id("User One Allowance"), amount: 50 },
        ],
        p_target_amount: 150,
      })
    )
    await provide(month)
    await page.close()
    await Promise.all(
      ["budget_allocations", "monthly_budget_targets"].map((table) =>
        ok(db.from(table).delete().eq("budget_month", budget_month))
      )
    )
  },
})

rebalanceTest("Adding funds from the pool and a category, and to an allowance on its own", async ({ page, month }) => {
  const [year, number] = month.split("-").map(Number)
  await page.clock.setFixedTime(new Date(year, number - 1, 15, 12))
  // From the month after, because the server renders "current month" by its own clock.
  await page.goto(`/budget?month=${year}-${String(number + 1).padStart(2, "0")}`)
  await page.getByRole("button", { name: "Previous month" }).click()

  const groceries = page.getByRole("button", { name: /Groceries/ })
  // By its text: by name, the copy button on the card matches too.
  const allowance = page.getByRole("button").filter({ hasText: "User One Allowance" })
  await expect(groceries).toContainText("€100,00")
  await expect(page.getByText("€0,00 of €150,00 spent")).toBeVisible()

  const addFunds = page.getByRole("heading", { name: "Add funds" })
  const dining = page.getByRole("button", { name: /Dining Out/ })
  await dining.getByTitle("Add funds to this category").click()
  await expect(addFunds).toBeVisible()
  await expect(page.getByRole("button", { name: /Allowance/ })).toBeHidden()
  await page.getByRole("button", { name: "Other", exact: true }).click()
  await page.getByLabel("Amount input").fill("6000")
  // The pool of 30 is picked already, and gives all it has.
  await expect(page.getByRole("button", { name: "€10,00 missing, pick another source" })).toBeDisabled()
  await page.getByRole("button", { name: /Groceries/ }).click()
  await page.getByRole("button", { name: "Add €40,00" }).click()
  await expect(addFunds).toBeHidden()
  await expect(groceries).toContainText("€90,00")
  await expect(dining).toContainText("€60,00")

  await allowance.getByTitle("Add funds to this category").click()
  await page.getByRole("button", { name: "Other", exact: true }).click()
  await page.getByLabel("Amount input").fill("8000")
  await page.getByRole("button", { name: "Add €30,00" }).click()
  await expect(addFunds).toBeHidden()
  await expect(allowance).toContainText("€80,00")
  await expect(groceries).toContainText("€90,00")
  await expect(page.getByText("€0,00 of €150,00 spent")).toBeVisible()
})
