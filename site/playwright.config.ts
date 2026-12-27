import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

const port = process.env.SITE_TEST_PORT ?? "5200"
if (!["5198", "5199", "5200"].includes(port)) throw new Error(`SITE_TEST_PORT ${port} is not permitted by the preview contract`)

export default defineConfig({
  testDir: "tests",
  testIgnore: /preview-dev\.spec\.ts/,
  timeout: 30_000,
  workers: 2,
  reporter: "list",
  outputDir: "test-results",
  // A failed test keeps its trace. The job site-browser uploads outputDir.
  use: { baseURL: `http://127.0.0.1:${port}/flow-design/`, trace: "retain-on-failure" },
  // Tests with the @webkit tag also run in WebKit.
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" }, grep: /@webkit/ },
  ],
  webServer: {
    command: `npx vite preview --config vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    url: `http://127.0.0.1:${port}/flow-design/en/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
