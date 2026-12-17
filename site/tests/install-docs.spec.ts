import { expect, test, type Locator } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { markdownStepTexts, nextThemeImport, stepBlocks, stepTexts } from "../../scripts/quality/install-steps.mjs"

// Get Started must hold every step that a new project needs before an item's install command works.
// Without the registry step, `shadcn add @flow-design/<item>` stops with "Unknown registry @flow-design".

const root = fileURLToPath(new URL("../../", import.meta.url))

/** The code blocks of the numbered steps in the source document's 導入 section. */
async function sourceSteps() {
  const source = await readFile(resolve(root, "docs/web/registry-gallery/get-started.md"), "utf8")
  const section = source.split("\n## 導入\n", 2)[1]?.split("\n## ", 1)[0] ?? ""
  return [...section.matchAll(/^ {3}```(?:sh|css)\n([\s\S]*?)\n {3}```$/gm)].map((match) => match[1].replace(/^ {3}/gm, ""))
}

async function expectedSteps() {
  const manifest = JSON.parse(await readFile(resolve(root, "registry/releases/manifest.json"), "utf8")) as { latest: string; cli: string }
  const catalog = JSON.parse(await readFile(resolve(root, "site/dist/r/catalog.json"), "utf8")) as { namespace: string; items: { name: string; install: { command: string; namespace: string } | null }[] }
  const button = catalog.items.find((item) => item.name === "button")!
  // The global CSS is the source document's step 4. The registry-install job (scripts/quality/install-candidate.mjs) runs the
  // steps that the built page shows, this CSS included, in a new project and in existing Vite and Next.js projects.
  const css = (await sourceSteps())[3]
  expect(css, "docs/web/registry-gallery/get-started.md has no step 4 CSS block").toMatch(/^@import "tailwindcss";$/m)
  return [
    `npx shadcn@${manifest.cli} init -t vite -b base -p nova -n my-app --no-monorepo\ncd my-app`,
    `npx shadcn@${manifest.cli} registry add "${catalog.namespace}=${button.install!.namespace}"`,
    button.install!.command,
    css,
  ]
}

test("Get Started lists the numbered install steps, including the Registry registration", async ({ page, request }) => {
  const steps = await expectedSteps()
  // Step 4's text gives the import from Next.js app/globals.css; the registry-install job uses this path and checks it
  // against where the CLI installs theme.css in a Next.js project without src/.
  const sourceNext = nextThemeImport(markdownStepTexts(await readFile(resolve(root, "docs/web/registry-gallery/get-started.md"), "utf8"))[3] ?? "")
  expect(sourceNext).toBe("../flow-design/foundation/theme.css")
  for (const [locale, heading, copy] of [["ja", "導入する", "コピー"], ["en", "Install", "Copy"]] as const) {
    const html = await (await request.get(`${locale}/docs/get-started/`)).text()
    // The same reader as the registry-install job, which runs these steps.
    expect(stepBlocks(html), `${locale}: static HTML`).toEqual(steps)
    expect(html).not.toContain("git clone")
    expect(nextThemeImport(stepTexts(html)[3] ?? ""), `${locale}: step 4's Next.js path`).toBe(sourceNext)

    await page.goto(`${locale}/docs/get-started/`)
    const article = page.locator("article.docs-general")
    await expect(article.getByRole("heading", { level: 2, name: heading })).toBeVisible()
    const items = article.locator("ol.docs-steps > li")
    await expect(items).toHaveCount(4)
    await expect(items.locator("pre code")).toHaveText(steps)
    // Each copy button names its step, and the visible word stays part of the name.
    for (const [index, item] of (await items.all()).entries()) {
      await expect(item.getByRole("button")).toHaveAccessibleName(locale === "ja" ? `手順 ${index + 1} を${copy}` : `${copy} step ${index + 1}`)
      await expect(item.getByRole("button")).toHaveText(copy)
    }
    // Tailwind's base styles remove list markers. The step numbers must stay visible.
    expect(await article.locator("ol.docs-steps").evaluate((list) => getComputedStyle(list).listStyleType)).toBe("decimal")
    // The step spacing must not be replaced by the general Docs list spacing.
    expect(await items.first().evaluate((item) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const style = getComputedStyle(item)
      return [parseFloat(style.paddingTop) / rem, parseFloat(style.paddingLeft) / rem]
    })).toEqual([0.6, 0.4])
    await expect(article.getByText(/既存プレビュー|existing preview|git clone/)).toHaveCount(0)
    // Step 4 covers existing projects: the import path is relative to the global CSS file, and shadcn's .dark goes too.
    // The Foundation is light-only (registry/foundation/theme.css, docs/web/tokens.md). With shadcn's .dark kept, the
    // Flow Design-only tokens keep light values in dark mode and fall below 4.5:1 (scripts/tokens/contrast-core.mjs).
    const step4 = items.nth(3).locator("p")
    await expect(step4.locator("code")).toHaveText(locale === "ja"
      ? ["src/index.css", ":root", ".dark", "@theme inline", "theme.css", "@import", "app/globals.css", sourceNext]
      : ["src/index.css", ":root", ".dark", "@theme inline", "theme.css", "app/globals.css", sourceNext])
    await expect(step4).toContainText(locale === "ja" ? "グローバル CSS からの相対パス" : "a path relative to your global CSS file")
    await expect(step4).toContainText(locale === "ja" ? "Foundation はライトテーマだけです。" : "The Foundation has a light theme only.")
    await expect(step4).not.toContainText(locale === "ja" ? "残します" : "keep your")
    expect(html).toContain("<code>.dark</code>")
  }
})

test("no code line runs under a copy button, and the button adds no empty band above the code", async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1112 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    for (const path of ["ja/docs/get-started/", "en/docs/get-started/", "en/docs/components/button/"]) {
      await page.goto(path)
      const blocks = page.locator(".docs-code")
      await expect(blocks.first()).toBeVisible()
      const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
      for (const block of await blocks.all()) {
        const [box, button, pre, code] = await Promise.all([block.boundingBox(), block.locator("button").boundingBox(), block.locator("pre").boundingBox(), block.locator("pre code").boundingBox()])
        const where = `${path} at ${viewport.width}px`
        // The scrolling code area ends where the button starts, so no code line can scroll under the button.
        expect(button!.x, where).toBeGreaterThanOrEqual(pre!.x + pre!.width - 0.5)
        expect(button!.y + button!.height, where).toBeLessThanOrEqual(box!.y + box!.height)
        // The first code line starts after the normal 1.3rem padding, the border and the line's half-leading (under 2rem),
        // not below a band for the button (3rem padding: about 52 px), and the button adds no height to the block.
        expect(code!.y - box!.y, where).toBeLessThan(2 * rem)
        expect(box!.height, where).toBeLessThanOrEqual(pre!.height + 2.5)
      }
    }
  }
})

// Boxes of the visible characters in a code block, with their offsets in its text content. Whitespace is left out: a space
// at a wrap point hangs past the end of the line and is not drawn. The boxes keep their position when a scrolling pre
// clips the text, so they show where the text ends.
const glyphBoxes = (element: Element) => {
  const range = document.createRange()
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const boxes: { index: number; left: number; right: number; top: number }[] = []
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent!
    for (let index = 0; index < text.length; index++) {
      if (/\s/.test(text[index])) continue
      range.setStart(node, index)
      range.setEnd(node, index + 1)
      const rect = range.getBoundingClientRect()
      boxes.push({ index: offset + index, left: rect.left, right: rect.right, top: rect.top })
    }
    offset += text.length
  }
  return boxes
}

// The first character of each displayed line, from top to bottom.
const lineStarts = (boxes: { index: number; left: number; top: number }[]) => {
  const lines = new Map<number, { index: number; left: number }>()
  for (const box of boxes) if (!lines.has(Math.round(box.top))) lines.set(Math.round(box.top), { index: box.index, left: box.left })
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line)
}

// The line starts of a command that are not after a newline of the command, a space, "/" or "=" (docs.tsx). Only a word (a run
// without a space, "/" or "=") that is wider than a continuation line (the code width less the 2-character indent) may break
// inside, so that the command does not scroll; a word with a hyphen then breaks after a hyphen. At 320 px,
// 「multi-step-registration」 breaks after 「multi-step-」, and 「issei51.github.io」, which has no hyphen, breaks where the line ends.
async function misplacedLineStarts(code: Locator) {
  const text = await code.evaluate((element) => element.textContent ?? "")
  const { character, lineWidth } = await code.evaluate((element) => {
    const probe = element.appendChild(document.createElement("span"))
    probe.style.cssText = "display: inline-block; width: 10ch; padding: 0; border: 0; text-indent: 0"
    const character = probe.getBoundingClientRect().width / 10
    probe.remove()
    return { character, lineWidth: element.getBoundingClientRect().width - 2 * character }
  })
  const wordAround = (index: number) => {
    let start = index
    let end = index
    while (start > 0 && /[^\s/=]/.test(text[start - 1])) start--
    while (end < text.length && /[^\s/=]/.test(text[end])) end++
    return text.slice(start, end)
  }
  return lineStarts(await code.evaluate(glyphBoxes)).slice(1)
    .filter((line) => {
      if (/[\s/=]/.test(text[line.index - 1])) return false
      const word = wordAround(line.index)
      return word.length * character <= lineWidth - 0.5 || (word.includes("-") && text[line.index - 1] !== "-")
    })
    .map((line) => `${text.slice(Math.max(0, line.index - 10), line.index)} / ${text.slice(line.index, line.index + 10)}`)
}

test("every install command stays in view without scrolling, with a gap before the copy button", async ({ page }) => {
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 834, height: 1112 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    for (const [path, commands, count] of [
      ["ja/docs/get-started/", "ol.docs-steps .docs-code", 4],
      ["en/docs/get-started/", "ol.docs-steps .docs-code", 4],
      ["ja/docs/components/button/", "section[aria-labelledby='docs-installation'] .docs-code", 1],
      ["en/docs/components/button/", "section[aria-labelledby='docs-installation'] .docs-code", 1],
      // The longest item name: at 320 px it is wider than a line.
      ["ja/docs/pages/multi-step-registration/", "section[aria-labelledby='docs-installation'] .docs-code", 1],
      ["en/docs/pages/multi-step-registration/", "section[aria-labelledby='docs-installation'] .docs-code", 1],
    ] as const) {
      await page.goto(path)
      await expect(page.locator(commands)).toHaveCount(count)
      const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
      for (const [index, block] of (await page.locator(".docs-code").all()).entries()) {
        const where = `${path} code block ${index + 1} at ${viewport.width}px`
        const [pre, buttonLeft, command] = await Promise.all([
          block.locator("pre").evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, right: element.getBoundingClientRect().right })),
          block.locator("button").evaluate((element) => element.getBoundingClientRect().left),
          block.evaluate((element, selector) => element.matches(selector), commands),
        ])
        // Usage code still scrolls. Every code area ends .75rem before the copy button, so clipped text does not touch it.
        expect(buttonLeft - pre.right, where).toBeGreaterThanOrEqual(0.75 * rem - 0.5)
        if (!command) continue
        // A command never scrolls: its end is always in view, also where the scrollbar is hidden until scrolling.
        expect(pre.scrollWidth, where).toBeLessThanOrEqual(pre.clientWidth)
        const textRight = Math.max(...(await block.locator("pre").evaluate(glyphBoxes)).map((box) => box.right))
        expect(buttonLeft - textRight, where).toBeGreaterThanOrEqual(0.75 * rem - 0.5)
      }
    }
  }
})

test("install commands wrap only after a space, \"/\" or \"=\"", async ({ page }) => {
  // docs.tsx: a command wraps after a space, "/" or "=", and a word with a hyphen moves to the next line as a whole. Without this,
  // 390 px split a host name (「issei51.g / ithub.io」), a file name (「theme. / css」) and the Registry name (「flow- / design」).
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 834, height: 1112 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    for (const [path, commands, count] of [
      ["ja/docs/get-started/", "ol.docs-steps .docs-code pre code", 4],
      ["en/docs/get-started/", "ol.docs-steps .docs-code pre code", 4],
      ["ja/docs/components/button/", "section[aria-labelledby='docs-installation'] .docs-code pre code", 1],
      ["en/docs/components/button/", "section[aria-labelledby='docs-installation'] .docs-code pre code", 1],
      ["en/docs/pages/multi-step-registration/", "section[aria-labelledby='docs-installation'] .docs-code pre code", 1],
    ] as const) {
      await page.goto(path)
      await expect(page.locator(commands)).toHaveCount(count)
      for (const [index, code] of (await page.locator(commands).all()).entries()) {
        expect(await misplacedLineStarts(code), `${path} command ${index + 1} at ${viewport.width}px`).toEqual([])
      }
    }
  }
})

test("at 320 px, no item's install command scrolls or wraps inside a word that fits a line", async ({ page }) => {
  // At 320 px the code area is narrower than the longest item names. Every Docs page shows its item's install command (a Docs
  // entry's slug is the item name in the catalog); the commands are the same in Japanese and English, so the English pages are read.
  test.setTimeout(180_000)
  const pages = JSON.parse(await readFile(resolve(root, "site/content/pages.json"), "utf8")) as { path: string; docs?: { slug: string } }[]
  const catalog = JSON.parse(await readFile(resolve(root, "site/dist/r/catalog.json"), "utf8")) as { items: { name: string; install: unknown }[] }
  const installable = new Set(catalog.items.filter((item) => item.install).map((item) => item.name))
  const paths = pages.filter((entry) => entry.docs && installable.has(entry.docs.slug)).map((entry) => entry.path)
  expect(paths.length).toBeGreaterThan(80)
  await page.setViewportSize({ width: 320, height: 640 })
  const problems: string[] = []
  for (const path of paths) {
    await page.goto(`en/${path}/`, { waitUntil: "domcontentloaded" })
    const code = page.locator("section[aria-labelledby='docs-installation'] .docs-code pre code")
    await expect(code, path).toHaveCount(1)
    // docs.tsx draws the command's lines after hydration; the static HTML has the plain command.
    await expect(code.locator(".docs-code-line").first(), path).toBeVisible()
    const scroll = await page.locator("section[aria-labelledby='docs-installation'] .docs-code pre").evaluate((element) => element.scrollWidth - element.clientWidth)
    if (scroll > 0) problems.push(`${path}: scrolls ${scroll}px`)
    for (const start of await misplacedLineStarts(code)) problems.push(`${path}: ${start}`)
  }
  expect(problems).toEqual([])
})

test("a wrapped command continues two characters in from the start of its line", async ({ page }) => {
  const [first] = await expectedSteps()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const locale of ["ja", "en"]) {
    await page.goto(`${locale}/docs/get-started/`)
    const codes = page.locator("ol.docs-steps .docs-code pre code")
    await expect(codes).toHaveCount(4)
    // Step 2, the Registry registration, is longer than the code area at 390 px, so it takes more than one line.
    const boxes = await codes.nth(1).evaluate(glyphBoxes)
    // Two characters of the code's font, measured with a 2ch box. WebKit snaps the box of a single glyph (8.45-10 px for an 8.41 px
    // glyph) and starts each line on a whole pixel, so the indent is compared with 2ch within 1 px; a missing indent is 0 px.
    const twoCharacters = await codes.nth(1).evaluate((element) => {
      const probe = element.appendChild(document.createElement("span"))
      probe.style.cssText = "display: inline-block; width: 2ch; padding: 0; border: 0; text-indent: 0"
      const width = probe.getBoundingClientRect().width
      probe.remove()
      return width
    })
    expect(twoCharacters, locale).toBeGreaterThan(10)
    const lines = lineStarts(boxes)
    expect(lines.length, locale).toBeGreaterThan(1)
    for (const line of lines.slice(1)) expect(Math.abs(line.left - lines[0].left - twoCharacters), `${locale}: indent ${line.left - lines[0].left} px, 2ch ${twoCharacters} px`).toBeLessThanOrEqual(1)
    // Step 1 has two commands. The second one starts a line at the left edge, not indented as a continuation.
    const firstLines = lineStarts(await codes.nth(0).evaluate(glyphBoxes))
    const secondCommand = firstLines.find((line) => line.index === first.indexOf("\n") + 1)
    expect(secondCommand, locale).toBeDefined()
    expect(Math.abs(secondCommand!.left - firstLines[0].left), locale).toBeLessThanOrEqual(0.5)
  }
})

test("code in Docs uses the site's mono font stack", async ({ page }) => {
  for (const locale of ["ja", "en"]) {
    await page.goto(`${locale}/docs/get-started/`)
    await expect(page.locator("ol.docs-steps pre code")).toHaveCount(4)
    const fonts = await page.evaluate(() => {
      // A code element outside Docs gets the site's base style (Tailwind's --font-mono).
      const reference = document.body.appendChild(document.createElement("code"))
      const site = getComputedStyle(reference).fontFamily
      reference.remove()
      return { site, inline: getComputedStyle(document.querySelector("ol.docs-steps p code")!).fontFamily, block: getComputedStyle(document.querySelector("ol.docs-steps pre code")!).fontFamily }
    })
    // Without Menlo and Monaco, macOS browsers show Latin code in Courier.
    expect(fonts.site, locale).toContain("Menlo")
    expect(fonts.inline, locale).toBe(fonts.site)
    expect(fonts.block, locale).toBe(fonts.site)
  }
})

test("the source document lists the same commands as the site, with the released CLI version", async () => {
  expect(await sourceSteps()).toEqual(await expectedSteps())
})

test("a denied Clipboard write on a step explains how to copy without naming a command", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: () => Promise.reject(new DOMException("denied", "NotAllowedError")) })
  })
  for (const [locale, button, message] of [
    ["ja", "手順 4 をコピー", "コピーできませんでした。テキストを選択して手動でコピーしてください。"],
    ["en", "Copy step 4", "Could not copy. Select the text and copy it manually."],
  ] as const) {
    await page.goto(`${locale}/docs/get-started/`)
    await page.getByRole("button", { name: button, exact: true }).click()
    await expect(page.getByRole("alert")).toHaveText(message)
    await expect(page.getByRole("button", { name: button, exact: true })).toBeVisible()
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
    // The CLI writes to src/ only in a project that has src/ (not the Next.js template), so the path starts at the @/ alias.
    await expect(section.getByText(`${label}: @/flow-design/components/ui/button.tsx`)).toBeVisible()
    await expect(section.getByText(file.path)).toHaveCount(0)
    await expect(section.getByText(file.target)).toHaveCount(0)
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
