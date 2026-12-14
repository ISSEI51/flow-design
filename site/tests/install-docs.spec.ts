import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"

// Get Started must hold every step that a new project needs before an item's install command works.
// Without the registry step, `shadcn add @flow-design/<item>` stops with "Unknown registry @flow-design".

const root = fileURLToPath(new URL("../../", import.meta.url))
const unescape = (value: string) => value.replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&")

async function expectedSteps() {
  const manifest = JSON.parse(await readFile(resolve(root, "registry/releases/manifest.json"), "utf8")) as { latest: string; cli: string }
  const catalog = JSON.parse(await readFile(resolve(root, "site/dist/r/catalog.json"), "utf8")) as { namespace: string; items: { name: string; install: { command: string; namespace: string } | null }[] }
  const button = catalog.items.find((item) => item.name === "button")!
  // The Vite project in the CI install check (scripts/quality/install-candidate.mjs) uses the same global CSS.
  const installer = await readFile(resolve(root, "scripts/quality/install-candidate.mjs"), "utf8")
  const css = installer.match(/writeFile\(join\(vite, "src\/index\.css"\), '(@import "tailwindcss";\\n@import "tw-animate-css";[^']*)'\)/)![1].replaceAll("\\n", "\n").trimEnd()
  return [
    `npx shadcn@${manifest.cli} init -t vite -b base -p nova -n my-app --no-monorepo\ncd my-app`,
    `npx shadcn@${manifest.cli} registry add "${catalog.namespace}=${button.install!.namespace}"`,
    button.install!.command,
    css,
  ]
}

test("Get Started lists the numbered install steps, including the Registry registration", async ({ page, request }) => {
  const steps = await expectedSteps()
  for (const [locale, heading, copy] of [["ja", "導入する", "コピー"], ["en", "Install", "Copy"]] as const) {
    const html = await (await request.get(`${locale}/docs/get-started/`)).text()
    const list = html.match(/<ol class="docs-steps">([\s\S]*?)<\/ol>/)?.[1] ?? ""
    expect([...list.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((match) => unescape(match[1])), `${locale}: static HTML`).toEqual(steps)
    expect(html).not.toContain("git clone")

    await page.goto(`${locale}/docs/get-started/`)
    const article = page.locator("article.docs-general")
    await expect(article.getByRole("heading", { level: 2, name: heading })).toBeVisible()
    const items = article.locator("ol.docs-steps > li")
    await expect(items).toHaveCount(4)
    await expect(items.locator("pre code")).toHaveText(steps)
    await expect(items.getByRole("button", { name: copy })).toHaveCount(4)
    // Tailwind's base styles remove list markers. The step numbers must stay visible.
    expect(await article.locator("ol.docs-steps").evaluate((list) => getComputedStyle(list).listStyleType)).toBe("decimal")
    await expect(article.getByText(/既存プレビュー|existing preview|git clone/)).toHaveCount(0)
  }
})

test("an item's Installation section points to Get Started and lists where the CLI writes the files", async ({ page }) => {
  const command = (await expectedSteps())[2]
  const catalog = JSON.parse(await readFile(resolve(root, "site/dist/r/catalog.json"), "utf8")) as { items: { name: string; files: { path: string; target: string }[] }[] }
  const [file] = catalog.items.find((item) => item.name === "button")!.files
  expect(file).toMatchObject({ path: "registry/components/ui/button.tsx", target: "src/flow-design/components/ui/button.tsx" })
  for (const [locale, link, label] of [["ja", "はじめる", "導入ファイル"], ["en", "Get Started", "Installed files"]] as const) {
    await page.goto(`${locale}/docs/components/button/`)
    const section = page.locator("section[aria-labelledby='docs-installation']")
    await expect(section.locator("pre code")).toHaveText(command)
    // A new shadcn project already has its own src/components/ui/button.tsx, so the page must name the Flow Design file.
    await expect(section.getByText(`${label}: ${file.target}`)).toBeVisible()
    await expect(section.getByText(file.path)).toHaveCount(0)
    await expect(section.getByRole("link", { name: link })).toHaveAttribute("href", `/flow-design/${locale}/docs/get-started/`)
  }
})

test("the Home closing section describes adding items, not running the preview", async ({ page }) => {
  for (const [locale, body] of [
    ["ja", "Registry から、必要な部品と画面をプロジェクトに追加します。"],
    ["en", "Add the components and pages you need to your project from the Registry."],
  ] as const) {
    await page.goto(`${locale}/`)
    await expect(page.locator("section.closing-section > p")).toHaveText(body)
  }
})
