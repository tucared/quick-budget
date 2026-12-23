// Builds a database from supabase/migrations and supabase/seeds, then runs
// supabase/tests. It uses PGlite, Postgres 17 inside Node: seconds, no Docker.
//
//   npm run test:db
import { readdirSync, readFileSync } from "node:fs"
import { URL } from "node:url"
import { PGlite } from "@electric-sql/pglite"
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto"
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp"
import { pgtap } from "@electric-sql/pglite/pgtap"

const supabase = new URL("../../supabase/", import.meta.url)
const sqlFiles = (folder) =>
  readdirSync(new URL(folder, supabase))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ name: folder + name, sql: readFileSync(new URL(folder + name, supabase), "utf8") }))

// Extensions PGlite doesn't have. Nothing we own depends on them.
const MISSING = /^CREATE EXTENSION IF NOT EXISTS "(pg_graphql|pg_stat_statements|supabase_vault)".*$/gm

const db = await PGlite.create({ extensions: { pgcrypto, pgtap, uuid_ossp } })
// Every file starts like a new Supabase connection, whatever the last one set.
const run = async ({ name, sql }) => {
  try {
    await db.exec("RESET ALL; SET search_path = public, extensions")
    return await db.exec(sql.replace(MISSING, ""))
  } catch (error) {
    console.error(`\n✗ ${name}: ${error.message}${error.where ? `\n  ${error.where}` : ""}`)
    process.exit(1)
  }
}

await run({ name: "supabase-stub.sql", sql: readFileSync(new URL("supabase-stub.sql", import.meta.url), "utf8") })
const build = [...sqlFiles("migrations/"), ...sqlFiles("seeds/")]
for (const file of build) await run(file)
console.log(`✓ built from ${build.length} migrations and seeds`)

let failed = false
for (const file of sqlFiles("tests/")) {
  // pgTAP answers in text rows: "ok 1 - …", "not ok 2 - …" and "# …" details.
  const lines = (await run(file))
    .flatMap((result) => result.rows.flatMap((row) => Object.values(row)))
    .filter((value) => typeof value === "string")
    .flatMap((value) => value.split("\n"))
  const passed = lines.filter((line) => line.startsWith("ok ")).length
  const problems = lines.filter((line) => /^(not ok|#)/.test(line))
  if (passed === 0 || problems.length > 0) failed = true
  console.log(`${passed === 0 || problems.length > 0 ? "✗" : "✓"} ${file.name}: ${passed} passed`)
  if (problems.length > 0) console.log(problems.join("\n"))
}
process.exit(failed ? 1 : 0)
