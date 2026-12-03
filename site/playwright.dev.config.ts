import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

export default defineConfig({
  testDir: "tests",
  testMatch: /preview-(dev|protocol)\.spec\.ts/,
  timeout: 30_000,
  workers: 2,
  reporter: "list",
  outputDir: "test-results-dev",
  use: { baseURL: "http://127.0.0.1:5198/flow-design/", browserName: "chromium" },
  webServer: {
    command: "SITE_PORT=5198 npm run site:dev",
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    url: "http://127.0.0.1:5198/flow-design/preview-contract.js",
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
