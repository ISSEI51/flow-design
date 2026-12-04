import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

// The preview contract intentionally trusts only the existing local site ports.
const port = 5198
const baseURL = `http://127.0.0.1:${port}/flow-design/`
export default defineConfig({
  testDir: "tests",
  testMatch: /theme-builder\.spec\.ts/,
  timeout: 30_000,
  workers: 2,
  reporter: "list",
  outputDir: "test-results/theme-builder",
  projects: [
    { name: "chromium", use: { browserName: "chromium", baseURL } },
    { name: "webkit", use: { browserName: "webkit", baseURL } },
    { name: "firefox", use: { browserName: "firefox", baseURL } },
  ],
  webServer: {
    command: `npx vite preview --config vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    url: `${baseURL}en/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
