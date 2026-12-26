import process from "node:process"
import { defineConfig } from "@playwright/test"

const { E2E_BASE_URL, E2E_START_PORT, AGENT_BROWSER_EXECUTABLE_PATH, AGENT_BROWSER_PROXY, AGENT_BROWSER_PROXY_BYPASS } =
  process.env

export default defineConfig({
  testDir: ".",
  workers: 1, // one browser: the Raspberry Pi has little memory
  retries: 0, // a flaky test must be seen, and fixed
  timeout: 90_000, // `next dev` compiles each page on its first visit
  globalTimeout: 5 * 60_000, // a stall ends with a report, instead of blocking an agent
  expect: { timeout: 20_000 },
  reporter: "list",
  use: {
    baseURL: E2E_BASE_URL,
    viewport: { width: 402, height: 714 },
    screenshot: "only-on-failure",
    launchOptions: { executablePath: AGENT_BROWSER_EXECUTABLE_PATH },
    proxy: AGENT_BROWSER_PROXY ? { server: AGENT_BROWSER_PROXY, bypass: AGENT_BROWSER_PROXY_BYPASS } : undefined,
  },
  webServer: E2E_START_PORT
    ? {
        command: `npm run dev -- --port ${E2E_START_PORT}`,
        cwd: "../..",
        url: `${E2E_BASE_URL}/login`,
        timeout: 120_000,
      }
    : undefined,
})
