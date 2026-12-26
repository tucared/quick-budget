// Clicks through the standard flows of the app in a real browser.
//
//   npm run test:e2e                      # all flows
//   npm run test:e2e -- -g "Rebalance"    # one flow; other Playwright options work too
//
// Playwright is installed in this folder, not in the root package.json, so that
// `npx agent-browser` stays the only browser tool agents see for exploring.
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createServer } from "node:net"
import process from "node:process"
import { fileURLToPath } from "node:url"

const here = fileURLToPath(new URL(".", import.meta.url))
const root = fileURLToPath(new URL("../../", import.meta.url))

try {
  process.loadEnvFile(root + ".env.local")
} catch {
  console.error("✗ .env.local is missing: see .env.local.example")
  process.exit(1)
}

// Never "whatever answers on port 3000": that can be another worktree, or an old
// build, and the tests would pass on code that isn't this. Next writes the URL
// of this folder's dev server in its lock file.
async function runningDevServer() {
  try {
    const { pid, appUrl } = JSON.parse(readFileSync(root + ".next/dev/lock", "utf8"))
    process.kill(pid, 0) // throws if a crash left the file behind
    await fetch(appUrl + "/login")
    return appUrl
  } catch {
    return null
  }
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().once("error", reject)
    server.listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

const runningUrl = await runningDevServer()
if (runningUrl) {
  process.env.E2E_BASE_URL = runningUrl
} else {
  process.env.E2E_START_PORT = String(await freePort())
  process.env.E2E_BASE_URL = `http://localhost:${process.env.E2E_START_PORT}`
}
console.log(runningUrl ? `Using the dev server on ${runningUrl}` : "Starting a dev server")

const playwright = (...args) =>
  spawnSync(process.execPath, [here + "node_modules/@playwright/test/cli.js", ...args], { cwd: here, stdio: "inherit" }).status ?? 1

// Where no browser is given, Playwright gets its own. Does nothing the next time.
if (!process.env.AGENT_BROWSER_EXECUTABLE_PATH && playwright("install", "chromium") !== 0) process.exit(1)
process.exit(playwright("test", ...process.argv.slice(2)))
