import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { animationsDone, contrast, css, parseColor, type Rgb } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

async function open(page: Page, id: string, surface?: string, heading?: string) {
  await page.goto(`/${surface ? `?surface=${surface}` : ""}#/${id}`)
  await page.getByRole("heading", { level: 1, name: heading, exact: true }).waitFor()
}
const openGlass = (page: Page) => open(page, "glass", undefined, "Glass")

/** 動き（transition、animation）が終わるまで待つ */
const settled = (target: Locator) =>
  expect.poll(() => target.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity).length)).toBe(0)

/** main の中の data-slot を持つ要素の、位置と大きさ。progress-indicator は、割合がない場合に動き続けるため除く */
const boxes = (page: Page) =>
  page.locator("main").evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>("[data-slot]:not([data-slot=progress-indicator])")].map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return `${el.dataset.slot} ${[x, y + window.scrollY, width, height].map((v) => v.toFixed(2)).join(" ")}`
    })
  )

/** 面の中の文字と SVG のアイコンごとに、その色と、背後の画素とのコントラストの最小値を求める */
async function worstContrast(page: Page, surface: Locator) {
  await settled(surface)
  const texts = await surface.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const found: { text: string; icon?: boolean; color: string; x: number; y: number; width: number; height: number }[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      // 省略記号で切れた文字は、見えている範囲だけを測る
      const text = range.getBoundingClientRect(), clip = node.parentElement!.getBoundingClientRect()
      const cut = getComputedStyle(node.parentElement!).overflowX !== "visible"
      const { x, y, height } = text
      const width = cut ? Math.min(text.right, clip.right) - x : text.width
      if (width > 1 && height > 1) found.push({ text: node.textContent.trim(), color: getComputedStyle(node.parentElement!).color, x, y, width, height })
    }
    for (const icon of root.querySelectorAll("svg")) {
      const { x, y, width, height } = icon.getBoundingClientRect()
      if (width > 1 && height > 1 && getComputedStyle(icon).visibility === "visible") found.push({ text: "icon", icon: true, color: getComputedStyle(icon).color, x, y, width, height })
    }
    return found
  })
  const style = await page.addStyleTag({ content: "* { color: transparent !important; caret-color: transparent !important; transition: none !important } svg { visibility: hidden !important }" })
  const shot = (await page.screenshot({ scale: "css" })).toString("base64")
  await style.evaluate((el) => (el as HTMLElement).remove())
  const behind = await page.evaluate(
    async ({ shot, texts }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${shot}`
      await image.decode()
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
      const context = canvas.getContext("2d", { willReadFrequently: true })!
      context.drawImage(image, 0, 0)
      return texts.map(({ x, y, width, height }) => {
        const { data } = context.getImageData(Math.floor(x), Math.floor(y), Math.ceil(width), Math.ceil(height))
        const colors = new Map<string, [number, number, number]>()
        for (let i = 0; i < data.length; i += 4) colors.set(`${data[i]},${data[i + 1]},${data[i + 2]}`, [data[i], data[i + 1], data[i + 2]])
        return [...colors.values()]
      })
    },
    { shot, texts }
  )
  return texts.map(({ text, icon, color }, i) => {
    const { rgb, alpha } = parseColor(color)
    const ratios = behind[i].map((under) => contrast(rgb.map((v, k) => v * alpha + under[k] * (1 - alpha)) as Rgb, under))
    return { text, limit: icon ? 3 : 4.5, ratio: Math.min(...ratios) }
  })
}

test.describe("without the provider", () => {
  for (const [id, heading] of [["button", "Button"], ["select", "Select"], ["date-picker", "Date Picker"], ["file-upload", "File Upload"], ["pagination", "Pagination"]] as const) {
    test(`${id}: no data-surface and no backdrop filter`, async ({ page }) => {
      await open(page, id, undefined, heading)
      expect(await page.locator("[data-surface]").count()).toBe(0)
      const filtered = await page.locator("main [data-slot]").evaluateAll((all) => all.filter((el) => (getComputedStyle(el).backdropFilter || "none") !== "none").length)
      expect(filtered).toBe(0)
    })
  }
})

test.describe("layout", () => {
  for (const [id, heading] of [["button", "Button"], ["input", "Input"], ["select", "Select"], ["checkbox", "Checkbox"], ["tabs", "Tabs"], ["date-picker", "Date Picker"], ["file-upload", "File Upload"], ["pagination", "Pagination"], ["view-switching", "View Switching"]] as const) {
    test(`${id}: every part keeps its position and size`, async ({ page }) => {
      await open(page, id, undefined, heading)
      const solid = await boxes(page)
      await page.goto("about:blank")
      await open(page, id, "glass", heading)
      await expect(page.locator("main [data-surface=glass]").first()).toBeAttached()
      expect(solid.length).toBeGreaterThan(0)
      expect(await boxes(page)).toEqual(solid)
    })
  }
})

test.describe("groups", () => {
  test("parts can change while the page is open", { tag: "@webkit" }, async ({ page }) => {
    await openGlass(page)
    const input = page.getByRole("textbox", { name: "会社名" })
    const controls = page.getByRole("checkbox", { name: "操作部品" })
    await expect(input).toHaveAttribute("data-surface", "glass")
    await input.fill("変更した名前")
    await controls.click()
    await expect(input).not.toHaveAttribute("data-surface")
    expect(await css(input, "box-shadow")).toBe("none")
    // 面を変えても、部品を作り直さない（入力した内容を保つ）
    await expect(input).toHaveValue("変更した名前")
    // 選んでいるグループは変わらない
    await page.getByRole("combobox", { name: "地域" }).click()
    await expect(page.locator("[data-slot=select-content]")).toHaveAttribute("data-surface", "glass")
    await page.keyboard.press("Escape")
    await controls.click()
    await expect(input).toHaveAttribute("data-surface", "glass")
  })

  test("surface=solid keeps one part opaque", async ({ page }) => {
    await openGlass(page)
    await page.getByRole("button", { name: "標準の面" }).click()
    const popover = page.getByRole("dialog", { name: "標準の面" })
    await expect(popover).toBeVisible()
    await expect(popover).not.toHaveAttribute("data-surface")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "絞り込み" }).click()
    await expect(page.getByRole("dialog", { name: "絞り込み" })).toHaveAttribute("data-surface", "glass")
  })
})

test.describe("fallback to the opaque surface", () => {
  // 標準の面の計算済みの値と比べる（"操作部品" を外した状態が標準の面）
  const faces = (page: Page) =>
    page.getByTestId("glass-controls").evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>("[data-slot]")].map((el) => {
        const s = getComputedStyle(el)
        return [el.dataset.slot, s.backgroundColor, s.backgroundImage, s.borderColor, s.boxShadow, s.backdropFilter || "none"].join(" | ")
      })
    )
  const solidFaces = async (page: Page) => {
    await page.getByRole("checkbox", { name: "操作部品" }).click()
    await expect(page.getByTestId("glass-controls").locator("[data-surface]")).toHaveCount(0)
    await expect.poll(async () => (await faces(page)).join()).not.toContain("blur")
    const target = page.getByTestId("glass-controls")
    await settled(target)
    const solid = await faces(page)
    await page.getByRole("checkbox", { name: "操作部品" }).click()
    await expect(page.getByRole("textbox", { name: "会社名" })).toHaveAttribute("data-surface", "glass")
    return solid
  }

  test("higher contrast, also while the page is open", async ({ page }) => {
    await openGlass(page)
    const solid = await solidFaces(page)
    const before = await boxes(page)
    await page.emulateMedia({ contrast: "more" })
    await expect(page.locator("[data-surface]")).toHaveCount(0)
    await settled(page.getByTestId("glass-controls"))
    expect(await faces(page)).toEqual(solid)
    expect(await boxes(page)).toEqual(before)
    await page.emulateMedia({ contrast: "no-preference" })
    await expect(page.getByRole("textbox", { name: "会社名" })).toHaveAttribute("data-surface", "glass")
  })

  test("forced colors", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" })
    await openGlass(page)
    await expect(page.locator("[data-surface]")).toHaveCount(0)
  })

  test("reduced transparency", async ({ page }) => {
    const session = await page.context().newCDPSession(page)
    await openGlass(page)
    const solid = await solidFaces(page)
    await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] })
    await expect(page.locator("[data-surface]")).toHaveCount(0)
    await settled(page.getByTestId("glass-controls"))
    expect(await faces(page)).toEqual(solid)
  })

  test("print", async ({ page }) => {
    await openGlass(page)
    const solid = await solidFaces(page)
    await page.emulateMedia({ media: "print" })
    await settled(page.getByTestId("glass-controls"))
    expect(await faces(page)).toEqual(solid)
  })
})

test.describe("legibility", () => {
  for (const dark of [false, true]) {
    test(`text on a menu surface reaches 4.5:1 and icons 3:1 over every content, ${dark ? "dark" : "light"}`, { tag: "@webkit" }, async ({ page }) => {
      await openGlass(page)
      await page.evaluate((on) => {
        document.documentElement.classList.toggle("dark", on)
        // プレビューのダークの配色（site/src/preview-theme.css）のうち、文字と面の色
        if (on) for (const [name, value] of Object.entries({ "--background": "#151515", "--foreground": "#f5f5f5", "--popover": "#242424", "--popover-foreground": "#f5f5f5", "--accent-foreground": "#f5f5f5", "--destructive": "#ff8585", "--primary": "#ededed", "--primary-foreground": "#151515" })) document.documentElement.style.setProperty(name, value)
      }, dark)
      const surfaces = [["絞り込み", page.getByRole("dialog", { name: "絞り込み" })], ["操作", page.getByRole("menu")]] as const
      for (const behind of ["黒", "白", "グラフの棒", "灰色の面", "部品"]) {
        await page.getByRole("tab", { name: behind, exact: true }).click()
        for (const [name, surface] of surfaces) {
          await page.getByTestId("glass-menus").getByRole("button", { name, exact: true }).click()
          await expect(surface).toHaveAttribute("data-surface", "glass")
          // 最後の項目（破壊的な操作）は、ハイライトした状態で測る
          if (name === "操作") {
            await expect.poll(() => surface.evaluate((el) => el.contains(document.activeElement))).toBe(true)
            await page.keyboard.press("End")
            await expect(surface.getByRole("menuitem", { name: "削除" })).toHaveAttribute("data-highlighted")
          }
          const results = await worstContrast(page, surface)
          expect(results.length).toBeGreaterThan(2)
          for (const { text, limit, ratio } of results) expect.soft(ratio, `${behind}, ${name}: ${text}`).toBeGreaterThanOrEqual(limit)
          await page.keyboard.press("Escape")
          await expect(surface).toBeHidden()
        }
      }
    })
  }
})

test.describe("states", () => {
  test("error, read-only and focus stay as on the opaque surface", async ({ page }) => {
    await openGlass(page)
    const read = () =>
      page.evaluate(() => {
        const of = (label: string) => getComputedStyle(document.querySelector(`[aria-label="${label}"]`)!)
        return { error: of("メール").borderColor, edge: of("会社名").borderColor, readOnly: of("契約番号").backgroundColor }
      })
    const glass = await read()
    await page.getByRole("textbox", { name: "会社名" }).focus()
    const ring = await css(page.getByRole("textbox", { name: "会社名" }), "outline")
    await page.getByRole("checkbox", { name: "操作部品" }).click()
    await expect(page.getByRole("textbox", { name: "会社名" })).not.toHaveAttribute("data-surface")
    await settled(page.getByTestId("glass-controls"))
    expect(await read()).toEqual(glass)
    await page.getByRole("textbox", { name: "会社名" }).focus()
    expect(await css(page.getByRole("textbox", { name: "会社名" }), "outline")).toBe(ring)
    expect(ring).toContain("solid")
  })

  test("a glass surface does not filter the backdrop again for the parts inside it", async ({ page }) => {
    await openGlass(page)
    await page.getByRole("button", { name: "Dialog", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "担当者を変更" })
    await expect(dialog).toHaveAttribute("data-surface", "glass")
    const trigger = dialog.getByRole("combobox", { name: "担当の地域" })
    await expect(trigger).toHaveAttribute("data-surface", "glass")
    expect(await css(trigger, "backdrop-filter")).toBe("none")
    // Dialog の中から開いたメニューは、Dialog の外（Portal）に置かれ、自分の背後をぼかす
    await trigger.click()
    const menu = page.locator("[data-slot=select-content]")
    await expect(menu).toHaveAttribute("data-surface", "glass")
    expect(await css(menu, "backdrop-filter")).toContain("blur")
    expect(await menu.evaluate((el) => el.closest("[data-slot=dialog-content]"))).toBeNull()
  })

  test("a menu over a glass Dialog shows the Dialog behind it", { tag: "@webkit" }, async ({ page }) => {
    await openGlass(page)
    await page.getByTestId("glass-menus").getByRole("button", { name: "Dialog", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "担当者を変更" })
    await dialog.getByRole("combobox", { name: "担当の地域" }).click()
    const menu = page.locator("[data-slot=select-content]")
    await expect(menu).toHaveAttribute("data-surface", "glass")
    await settled(menu)
    // 一覧の上端の、Dialog と重なる位置（文字のない余白）の色。Dialog の内側に赤い面を置き、色が変わることを確かめる
    const color = async () => {
      const box = (await menu.boundingBox())!
      const shot = (await page.screenshot({ scale: "css", clip: { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 3), width: 4, height: 4 } })).toString("base64")
      return page.evaluate(async (data) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const context = Object.assign(document.createElement("canvas"), { width: 4, height: 4 }).getContext("2d")!
        context.drawImage(image, 0, 0)
        return [...context.getImageData(1, 1, 1, 1).data]
      }, shot)
    }
    const [r, , b] = await color()
    expect(Math.abs(r - b)).toBeLessThan(12)
    await dialog.evaluate((el) => {
      const red = document.createElement("div")
      red.style.cssText = "position:absolute;inset:0;background:#d00;pointer-events:none"
      el.append(red)
    })
    await expect.poll(async () => { const [red, , blue] = await color(); return red - blue }).toBeGreaterThan(40)
  })
})

// 浮かぶ Sidebar、ヘッダー、Bottom Navigation。画面は preview/src/ssr/floating-layout-harness.tsx
async function openShell(page: Page, query: string) {
  await page.unroute("**/ssr.html*")
  await page.route("**/ssr.html*", async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/floating-layout-harness.tsx") })
  })
  await page.goto(`/ssr.html?overlay=1&bottom=1&table=wide&${query}`)
  await page.waitForSelector("html[data-ready]")
  await animationsDone(page.locator("body"))
}
/** 文字とアイコンを除いた、面の中央の画素の色 */
async function middles(page: Page, targets: Locator[]) {
  const points = await Promise.all(targets.map((target) => target.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })))
  const style = await page.addStyleTag({ content: "* { color: transparent !important; transition: none !important } svg { visibility: hidden !important }" })
  const shot = (await page.screenshot({ scale: "css" })).toString("base64")
  await style.evaluate((el) => (el as HTMLElement).remove())
  return page.evaluate(async ({ shot, points }) => {
    const image = new Image()
    image.src = `data:image/png;base64,${shot}`
    await image.decode()
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
    const context = canvas.getContext("2d", { willReadFrequently: true })!
    context.drawImage(image, 0, 0)
    return points.map(([x, y]) => [...context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3))
  }, { shot, points })
}
const isPhone = (page: Page) => page.viewportSize()!.width < 768

test.describe("Sidebar and header", { tag: "@webkit" }, () => {
  test("every part keeps its position and size, and the panels filter what lies behind them", async ({ page }) => {
    const read = () =>
      page.locator("[data-slot=sidebar-wrapper]").evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>("[data-slot]")].map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return `${el.dataset.slot} ${[x, y, width, height].map((v) => v.toFixed(2)).join(" ")}`
        })
      )
    for (const header of ["bar", "buttons"]) {
      await openShell(page, `header=${header}&nav=1`)
      const solid = await read()
      expect(solid.length).toBeGreaterThan(10)
      await openShell(page, `header=${header}&nav=1&surface=glass`)
      expect(await read()).toEqual(solid)
      const panels = [header === "bar" ? page.locator("[data-slot=app-shell-header-bar]") : page.getByTestId("fl-search"), isPhone(page) ? page.locator("[data-slot=bottom-nav] > ul") : page.locator("[data-slot=sidebar-container]")]
      for (const panel of panels) expect(await css(panel, "backdrop-filter")).toContain("blur")
      // バーの中のボタンは、ガラスを重ねない
      if (header === "bar") expect(await css(page.getByTestId("fl-search"), "backdrop-filter")).toBe("none")
      // リンクを囲む nav と無効なボタンも、ボタンの形ではそれぞれ 1 つの面になる
      if (!isPhone(page)) for (const id of ["fl-header-nav", "fl-disabled"]) expect(await css(page.getByTestId(id), "backdrop-filter"), id).toContain(header === "bar" ? "none" : "blur")
    }
  })

  for (const theme of ["light", "dark"]) {
    test(`text reaches 4.5:1 and icons 3:1 over a black and a white area, ${theme}`, async ({ page }) => {
      await openShell(page, `header=bar&surface=glass&theme=${theme}`)
      // 現在位置の項目を含めて、パネルの背後の全体を 1 色にする
      const behind = await page.locator("[data-slot=app-shell-main]").evaluateHandle((main) => {
        const area = document.createElement("div")
        area.style.cssText = "position:absolute;inset:0;z-index:1"
        main.parentElement!.insertBefore(area, main.nextSibling)
        if (document.querySelector("[data-slot=sidebar-container]")) area.style.left = "-300px"
        return area
      })
      const panels = isPhone(page) ? [page.getByTestId("fl-header"), page.locator("[data-slot=bottom-nav] > ul")] : [page.locator("[data-slot=sidebar-container]"), page.getByTestId("fl-header")]
      for (const color of ["#000", "#fff"]) {
        await behind.evaluate((el, value) => { el.style.background = value }, color)
        for (const panel of panels) {
          const results = await worstContrast(page, panel)
          expect(results.length).toBeGreaterThan(2)
          for (const { text, limit, ratio } of results) expect.soft(ratio, `${color}: ${text}`).toBeGreaterThanOrEqual(limit)
        }
      }
    })
  }

  for (const theme of ["light", "dark"]) {
    test(`header with links: the links reach 4.5:1, and a disabled button is as dense as the others, ${theme}`, async ({ page }) => {
      test.skip(isPhone(page), "狭い画面のヘッダーは 1 つのバー")
      await openShell(page, `header=buttons&nav=1&surface=glass&theme=${theme}`)
      const behind = await page.locator("[data-slot=app-shell-main]").evaluateHandle((main) => {
        const area = document.createElement("div")
        area.style.cssText = "position:absolute;inset:0;z-index:1"
        main.parentElement!.insertBefore(area, main.nextSibling)
        return area
      })
      for (const color of ["#000", "#fff"]) {
        await behind.evaluate((el, value) => { el.style.background = value }, color)
        const links = await worstContrast(page, page.getByTestId("fl-header-nav"))
        expect(links.map(({ text }) => text)).toEqual(["営業", "請求", "分析"])
        for (const { text, limit, ratio } of links) expect.soft(ratio, `${color}: ${text}`).toBeGreaterThanOrEqual(limit)
        const [enabled, disabled] = await middles(page, [page.getByTestId("fl-search"), page.getByTestId("fl-disabled")])
        for (const i of [0, 1, 2]) expect.soft(Math.abs(enabled[i] - disabled[i]), `${color}: ${enabled} / ${disabled}`).toBeLessThanOrEqual(6)
      }
    })
  }

  test("without the overlay, and with parts that do not name them, the panels stay opaque", async ({ page }) => {
    await openShell(page, "surface=menu,control")
    for (const panel of ["[data-slot=app-shell-header]", "[data-slot=sidebar-container]", "[data-slot=bottom-nav] > ul"]) {
      for (const el of await page.locator(panel).all()) await expect(el).not.toHaveAttribute("data-surface")
    }
    // ヘッダーが内容に重ならない構成と、浮かばない Sidebar では、背後に内容がない
    await page.unroute("**/ssr.html*")
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/floating-layout-harness.tsx") })
    })
    await page.goto("/ssr.html?variant=sidebar&surface=glass")
    await page.waitForSelector("html[data-ready]")
    await expect(page.locator("[data-slot=app-shell-header]")).not.toHaveAttribute("data-surface")
    if (!isPhone(page)) await expect(page.locator("[data-slot=sidebar-container]")).not.toHaveAttribute("data-surface")
  })

  test("phone: the Sidebar in the Sheet shows the page behind it", async ({ page }) => {
    test.skip(!isPhone(page), "モバイルの幅だけの構成")
    await openShell(page, "surface=glass")
    await page.getByTestId("fl-trigger").click()
    const sheet = page.locator("[data-slot=sidebar][data-mobile=true]")
    await expect(sheet).toHaveAttribute("data-surface", "glass")
    await animationsDone(sheet)
    const filter = await css(sheet, "backdrop-filter")
    expect(filter).toContain("blur")
    expect(filter).toContain("brightness")
  })
})

// 画面を暗くする Overlay（黒 40%）の上に表示する部品。画面は preview/src/ssr/glass-harness.tsx
test.describe("above an overlay", { tag: "@webkit" }, () => {
  /** 面の data-slot と、表示する幅。phone は、狭い画面だけで Overlay の上に表示する部品 */
  const surfaces: Record<string, { phone?: boolean; open?: (page: Page) => Promise<void> }> = {
    "dialog-content": {},
    "command-dialog": {},
    "alert-dialog-content": {},
    "confirm-action-dialog": {},
    "unsaved-changes-dialog": { open: (page) => page.getByTestId("open").click() },
    "discard-changes-alert": {},
    "sheet-content": {},
    "drawer-popup": {},
    "date-picker-drawer": { phone: true, open: (page) => page.locator("[data-slot=date-picker-trigger]").click() },
    sidebar: { phone: true, open: (page) => page.getByTestId("open").click() },
  }

  async function openPart(page: Page, part: string) {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/glass-harness.tsx") })
    })
    await page.goto(`/ssr.html?part=${part}`)
    // 面だけの画面では、html に高さがないため、見えることを条件にしない
    await page.waitForSelector("html[data-ready]", { state: "attached" })
  }

  /** 縁の光を除いた内側で、最も多い画素の色。面の色になる */
  async function panelColor(page: Page, surface: Locator) {
    await settled(page.locator("body"))
    const { x, y, width, height } = (await surface.boundingBox())!
    const shot = (await page.screenshot({ scale: "css" })).toString("base64")
    return page.evaluate(async ({ shot, box }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${shot}`
      await image.decode()
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
      const context = canvas.getContext("2d", { willReadFrequently: true })!
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(...(box as [number, number, number, number]))
      const count = new Map<string, number>()
      for (let i = 0; i < data.length; i += 4) { const key = `${data[i]},${data[i + 1]},${data[i + 2]}`; count.set(key, (count.get(key) ?? 0) + 1) }
      return [...count].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number)
    }, { shot, box: [x + 20, y + 20, width - 40, height - 40].map(Math.round) })
  }

  // WebKit のスクリーンショットは backdrop-filter を描画しないため、指定した値だけを確かめる
  async function expectBright(page: Page, surface: Locator, browserName: string) {
    await expect(surface).toHaveAttribute("data-surface", "glass")
    expect(await css(surface, "backdrop-filter")).toContain("brightness(1.6667)")
    if (browserName === "chromium") for (const value of await panelColor(page, surface)) expect(value).toBeGreaterThanOrEqual(250)
  }

  for (const [slot, { phone, open }] of Object.entries(surfaces)) {
    test(`${slot}: the panel is white over a white page`, async ({ page, browserName }) => {
      test.skip(!!phone && !isPhone(page), "狭い画面だけで Overlay の上に表示する")
      await openPart(page, slot)
      await open?.(page)
      const surface = page.locator(`[data-slot=${slot}][role=dialog], [data-slot=${slot}][role=alertdialog]`)
      await expect(surface).toBeVisible()
      expect(await page.locator("[data-slot$=-overlay]").count()).toBe(1)
      await expectBright(page, surface, browserName)
    })
  }

  test("a dialog opened from a sheet has no overlay of its own, and is white too", async ({ page, browserName }) => {
    await openPart(page, "nested")
    expect(await page.locator("[data-slot$=-overlay]").count()).toBe(1)
    await expectBright(page, page.getByTestId("nested"), browserName)
  })

  test("a sheet that is not modal has no overlay, and what lies behind it is not made brighter", async ({ page }) => {
    await openPart(page, "sheet-not-modal")
    const sheet = page.locator("[data-slot=sheet-content]")
    await expect(sheet).toHaveAttribute("data-surface", "glass")
    expect(await page.locator("[data-slot$=-overlay]").count()).toBe(0)
    const filter = await css(sheet, "backdrop-filter")
    expect(filter).toContain("blur")
    expect(filter).not.toContain("brightness")
  })

  test("the list above names every surface of the Registry that stands above an overlay", async ({ browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "ソースだけを読むため、1 つの環境で足りる")
    const root = join(import.meta.dirname, "../../registry")
    const found = new Set<string>()
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".tsx"))) {
      const source = readFileSync(join(root, file), "utf8")
      // Overlay を描画する部品の面と、その部品を使って data-slot を書き換えた面
      if (/<\w*Overlay \/>/.test(source)) for (const [tag] of source.matchAll(/<\w+Primitive\.Popup\b[^>]*/g)) found.add(/data-slot="([^"]+)"/.exec(tag)![1])
      for (const [tag] of source.matchAll(/<(?:Alert)?(?:Dialog|Sheet|Drawer)Content\b[^>]*/g)) { const slot = /data-slot="([^"]+)"/.exec(tag); if (slot) found.add(slot[1]) }
    }
    expect([...found].sort()).toEqual(Object.keys(surfaces).sort())
  })
})

test.describe("grey planes", { tag: "@webkit" }, () => {
  // 暗い色は、サイトの Gallery が使う値（site/src/preview-theme.css）と、サイトの値（site/src/site-theme.css）
  const themes: Record<string, Record<string, string>> = {
    light: {},
    "dark, preview": { "--background": "#151515", "--foreground": "#f5f5f5", "--muted-foreground": "#b4b4b4" },
    "dark, site": { "--background": "#000000", "--foreground": "#f5f5f5", "--muted-foreground": "#bdbdbd" },
  }
  for (const [theme, colors] of Object.entries(themes)) {
    test(`text reaches 4.5:1 everywhere on the planes, ${theme}`, async ({ page }) => {
      await page.route("**/ssr.html*", async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/glass-harness.tsx") })
      })
      await page.goto("/ssr.html?part=background")
      await page.waitForSelector("html[data-ready]")
      await expect(page.locator("[data-slot=glass-background]")).toHaveCount(2)
      // 2 つの背景の gradient の id は重ならず、それぞれの面が自分の gradient を使う
      const uses = await page.locator("[data-slot=glass-background]").evaluateAll((all) => all.map((svg) => ({
        ids: [...svg.querySelectorAll("radialGradient")].map((el) => el.id),
        fills: [...svg.querySelectorAll("circle")].map((el) => /url\("?#([^")]+)/.exec(el.getAttribute("fill")!)?.[1]).filter(Boolean),
      })))
      for (const { ids, fills } of uses) expect(fills).toEqual(ids)
      expect(new Set(uses.flatMap(({ ids }) => ids)).size).toBe(12)

      await page.evaluate((values) => {
        document.documentElement.classList.toggle("dark", Object.keys(values).length > 0)
        for (const [name, value] of Object.entries(values)) document.documentElement.style.setProperty(name, value)
      }, colors)
      const shot = (await page.screenshot({ scale: "css" })).toString("base64")
      const pixels = await page.evaluate(async (data) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
        const context = canvas.getContext("2d", { willReadFrequently: true })!
        context.drawImage(image, 0, 0)
        const bytes = context.getImageData(0, 0, image.width, image.height).data
        const colors = new Map<string, [number, number, number]>()
        for (let i = 0; i < bytes.length; i += 4) colors.set(`${bytes[i]},${bytes[i + 1]},${bytes[i + 2]}`, [bytes[i], bytes[i + 1], bytes[i + 2]])
        return [...colors.values()]
      }, shot)
      expect(pixels.length, "面の濃さが変わる").toBeGreaterThan(5)
      // 補助の文字は、ライトでは #505050（docs/web/glass.md）、ダークでは muted-foreground
      for (const name of ["var(--foreground)", theme === "light" ? "#505050" : "var(--muted-foreground)"]) {
        const { rgb } = parseColor(await page.evaluate((value) => {
          const el = document.body.appendChild(document.createElement("i"))
          el.style.color = value
          const { color } = getComputedStyle(el)
          el.remove()
          return color
        }, name))
        expect(Math.min(...pixels.map((pixel) => contrast(rgb, pixel))), name).toBeGreaterThanOrEqual(4.5)
      }
    })
  }

  for (const dir of ["ltr", "rtl"]) {
    test(`the centre lies at the end side, and with side="start" at the start side, ${dir}`, async ({ page }) => {
      await page.route("**/ssr.html*", async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/glass-harness.tsx") })
      })
      await page.goto("/ssr.html?part=background")
      await page.waitForSelector("html[data-ready]")
      await page.evaluate((value) => { document.documentElement.dir = value }, dir)
      for (const side of ["end", "start"]) {
        const shot = (await page.getByTestId(side).screenshot({ scale: "css" })).toString("base64")
        // 左と右の 3 分の 1 の、灰色の平均の濃さ
        const [left, right] = await page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
          const context = canvas.getContext("2d", { willReadFrequently: true })!
          context.drawImage(image, 0, 0)
          const third = Math.floor(image.width / 3)
          return [0, image.width - third].map((x) => {
            const { data: bytes } = context.getImageData(x, 0, third, image.height)
            let sum = 0
            for (let i = 0; i < bytes.length; i += 4) sum += 255 - bytes[i]
            return sum / (bytes.length / 4)
          })
        }, shot)
        const centre = (side === "end") === (dir === "ltr") ? right : left
        expect(centre, side).toBeGreaterThan((centre === right ? left : right) + 5)
      }
    })
  }
})
