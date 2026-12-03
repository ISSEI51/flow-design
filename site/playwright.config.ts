import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

export default defineConfig({
  testDir: "tests",
  testIgnore: /preview-dev\.spec\.ts/,
  timeout: 30_000,
  workers: 2,
  reporter: "list",
  outputDir: "test-results",
  use: { baseURL: "http://127.0.0.1:5200/flow-design/", browserName: "chromium" },
  webServer: {
    command: "npx vite preview --config vite.config.ts --host 127.0.0.1 --port 5200 --strictPort",
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    url: "http://127.0.0.1:5200/flow-design/en/",
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
