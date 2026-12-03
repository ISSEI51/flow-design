import { fileURLToPath } from "node:url"
import { defineConfig } from "@playwright/test"

const repository = fileURLToPath(new URL("../../../../", import.meta.url))

// Run only in an integration checkout after the shared browser slot is assigned.
export default defineConfig({
  testDir: ".",
  testMatch: "managed-regression.spec.ts",
  outputDir: "/tmp/flow-app-structure-regression-results",
  reporter: "list",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:5200/flow-design/", browserName: "chromium", viewport: { width: 1280, height: 900 } },
  webServer: [
    {
      command: "npx vite --config site/vite.config.ts --host 127.0.0.1 --port 5200 --strictPort",
      cwd: repository,
      url: "http://127.0.0.1:5200/flow-design/tests/preview-harness.html",
      reuseExistingServer: false,
    },
    {
      command: "npx vite --config preview/vite.config.ts --host 127.0.0.1 --port 5174 --strictPort",
      cwd: repository,
      url: "http://127.0.0.1:5174/",
      reuseExistingServer: false,
    },
  ],
})
