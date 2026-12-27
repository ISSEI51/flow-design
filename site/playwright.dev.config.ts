import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

const port = Number(process.env.SITE_DEV_TEST_PORT ?? 5198)
if (![5198, 5199, 5200].includes(port)) throw new Error("SITE_DEV_TEST_PORT must be 5198, 5199, or 5200")

export default defineConfig({
  testDir: "tests",
  testMatch: /preview-(dev|protocol)\.spec\.ts/,
  timeout: 30_000,
  workers: 2,
  reporter: "list",
  outputDir: "test-results-dev",
  use: { baseURL: `http://127.0.0.1:${port}/flow-design/`, browserName: "chromium", trace: "retain-on-failure" },
  webServer: {
    command: `SITE_PORT=${port} npm run site:dev`,
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    url: `http://127.0.0.1:${port}/flow-design/preview-contract.js`,
    reuseExistingServer: false,
    // The first request builds the preview artifacts; the start took 17 to 31 s on the runners of GitHub.
    timeout: 120_000,
  },
})
