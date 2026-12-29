import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { animationsDone, contrast, css, openedOverlay, parseColor, type Rgb } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

async function open(page: Page, id: string, surface?: string, heading?: string) {
  await page.goto(`/${surface ? `?surface=${surface}` : ""}#/${id}`)
  await page.getByRole("heading", { level: 1, name: heading, exact: true }).waitFor()
}
const openGlass = (page: Page) => open(page, "glass", undefined, "Glass")

/**
 * 開く動きが始まり、動き（transition、animation）が終わるまで待つ。
 * 表示した直後の面は data-starting-style を持ち、次のフレームで動きが始まる。その前は、動きの数が 0 で、面は透明のまま。
 */
const settled = (target: Locator) =>
  expect.poll(() => target.evaluate(async (el) => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    const starting = [el, ...el.querySelectorAll("*")].filter((e) => e.hasAttribute("data-starting-style")).map((e) => `${(e as HTMLElement).dataset.slot} is about to open`)
    const moving = el.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity)
    return [...starting, ...moving.map((a) => `${((a.effect as KeyframeEffect).target as HTMLElement).dataset.slot} ${(a as CSSTransition).transitionProperty} at ${a.currentTime}, page time ${document.timeline.currentTime}`)]
  })).toEqual([])

/** main の中の data-slot を持つ要素の、位置と大きさ。progress-indicator は、割合がない場合に動き続けるため除く */
const boxes = (page: Page) =>
  page.locator("main").evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>("[data-slot]:not([data-slot=progress-indicator])")].map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return `${el.dataset.slot} ${[x, y + window.scrollY, width, height].map((v) => v.toFixed(2)).join(" ")}`
    })
  )

/**
 * 面の中の文字と SVG のアイコンごとに、その色と、背後の画素とのコントラストの最小値を求める。
 * edges を指定すると、枠のある操作部品の、上の辺の中央の色と、その外側か内側（差の大きい方）とのコントラストも求める。
 */
async function worstContrast(page: Page, surface: Locator, edges?: string) {
  await settled(surface)
  const texts = await surface.evaluate((root, edges) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const found: { text: string; icon?: boolean; edge?: boolean; color: string; x: number; y: number; width: number; height: number }[] = []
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
    for (const field of edges ? root.querySelectorAll(edges) : []) {
      const { x, y, width, height } = field.getBoundingClientRect()
      found.push({ text: `edge of ${field.getAttribute("aria-label") ?? field.textContent}`, edge: true, color: getComputedStyle(field).borderTopColor, x, y, width, height })
    }
    return found
  }, edges)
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
      return texts.map(({ edge, x, y, width, height }) => {
        if (edge) return [y + 4, y - 4].map((at) => [...context.getImageData(Math.round(x + width / 2), Math.round(at), 1, 1).data].slice(0, 3) as [number, number, number])
        const { data } = context.getImageData(Math.floor(x), Math.floor(y), Math.ceil(width), Math.ceil(height))
        const colors = new Map<string, [number, number, number]>()
        for (let i = 0; i < data.length; i += 4) colors.set(`${data[i]},${data[i + 1]},${data[i + 2]}`, [data[i], data[i + 1], data[i + 2]])
        return [...colors.values()]
      })
    },
    { shot, texts }
  )
  return texts.map(({ text, icon, edge, color }, i) => {
    const { rgb, alpha } = parseColor(color)
    if (edge) {
      const [inside] = behind[i], line = rgb.map((v, k) => v * alpha + inside[k] * (1 - alpha)) as Rgb
      return { text, limit: 3, ratio: Math.max(...behind[i].map((side) => contrast(line, side))) }
    }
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
      // 表の行は、読み込みの表示の後に出る。高さが違うため、行が出てから測る
      const loaded = () => expect(page.locator("main [data-slot=data-table-loading-row]")).toHaveCount(0)
      await open(page, id, undefined, heading)
      await loaded()
      const solid = await boxes(page)
      await page.goto("about:blank")
      await open(page, id, "glass", heading)
      await expect(page.locator("main [data-surface=glass]").first()).toBeAttached()
      await loaded()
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
    const content = page.locator("[data-slot=select-content]")
    await expect(content).toHaveAttribute("data-surface", "glass")
    // Select は、開く前の閉じた一覧も DOM に置き、次のフレームで開く。属性だけを待つと、開く前に Escape を押すことがある（run 52569785181）
    await openedOverlay(content)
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
  // 背後の内容ごとに 1 つのテストにする：5 つを 1 つのテストで測ると、遅い環境の CI で 30 秒の制限に達する
  for (const dark of [false, true]) {
    for (const behind of ["黒", "白", "グラフの棒", "灰色の面", "部品"]) {
      test(`text on a menu surface reaches 4.5:1 and icons 3:1 over ${behind}, ${dark ? "dark" : "light"}`, { tag: "@webkit" }, async ({ page }) => {
        await openGlass(page)
        await page.evaluate((on) => {
          document.documentElement.classList.toggle("dark", on)
          // プレビューのダークの配色（site/src/preview-theme.css）のうち、文字と面の色
          if (on) for (const [name, value] of Object.entries({ "--background": "#151515", "--foreground": "#f5f5f5", "--popover": "#242424", "--popover-foreground": "#f5f5f5", "--accent-foreground": "#f5f5f5", "--destructive": "#ff8585", "--primary": "#ededed", "--primary-foreground": "#151515" })) document.documentElement.style.setProperty(name, value)
        }, dark)
        const surfaces = [["絞り込み", page.getByRole("dialog", { name: "絞り込み" })], ["操作", page.getByRole("menu")]] as const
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
      })
    }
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
    test(`header with links: the links reach 4.5:1, and a disabled button is as dense as the others, ${theme}`, async ({ page, isMobile }) => {
      test.skip(isMobile, "狭い画面のヘッダーは 1 つのバー")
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

  test("phone: the Sidebar in the Sheet shows the page behind it", async ({ page, isMobile }) => {
    test.skip(!isMobile, "モバイルの幅だけの構成")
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
  /** 面の data-slot */
  const surfaces = ["dialog-content", "command-dialog", "alert-dialog-content", "confirm-action-dialog", "unsaved-changes-dialog", "discard-changes-alert", "sheet-content", "drawer-popup"]
  /** 押して開く部品 */
  const triggers: Record<string, string> = { "unsaved-changes-dialog": "[data-testid=open]", "date-picker-drawer": "[data-slot=date-picker-trigger]", sidebar: "[data-testid=open]" }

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

  async function expectWhite(page: Page, slot: string, browserName: string) {
    await openPart(page, slot)
    if (triggers[slot]) await page.locator(triggers[slot]).click()
    const surface = page.locator(`[data-slot=${slot}][role=dialog], [data-slot=${slot}][role=alertdialog]`)
    await expect(surface).toBeVisible()
    expect(await page.locator("[data-slot$=-overlay]").count()).toBe(1)
    await expectBright(page, surface, browserName)
  }

  for (const slot of surfaces) {
    test(`${slot}: the panel is white over a white page`, async ({ page, browserName }) => {
      await expectWhite(page, slot, browserName)
    })
  }

  // 狭い画面だけで Overlay の上に表示する部品
  for (const slot of ["date-picker-drawer", "sidebar"]) {
    test(`phone, ${slot}: the panel is white over a white page`, async ({ page, browserName, isMobile }) => {
      test.skip(!isMobile, "デスクトップでは Overlay の上に表示しない")
      await expectWhite(page, slot, browserName)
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
    expect([...found].sort()).toEqual([...surfaces, "date-picker-drawer", "sidebar"].sort())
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

// docs/web/glass.md の表の部品をすべて表示する。画面は preview/src/ssr/glass-parts.tsx
test.describe("every part", { tag: "@webkit" }, () => {
  /** 面の見え方。field と mark は、背後が透ける面（mark はぼかさない）、tint は、塗りの色の上の光 */
  type Face = "panel" | "field" | "mark" | "tint" | "veil"
  type Part = { step: string; surface: string; face: Face }
  const inPage = (surface: string, face: Face): Part => ({ step: "controls", surface: `[data-testid=controls] ${surface}`, face })
  /** glass.md の表の名前と、その部品の面 */
  const parts: Record<"menu" | "control", Record<string, Part[]>> = {
    menu: {
      "Dropdown Menu": [{ step: "menus", surface: "[data-slot=dropdown-menu-content]", face: "panel" }],
      "Select": [{ step: "menus", surface: "[data-slot=select-content]", face: "panel" }],
      "Combobox": [{ step: "menus", surface: "[data-slot=combobox-content]", face: "panel" }],
      "Multi Select の一覧": [{ step: "multi", surface: "[data-slot=combobox-content]", face: "panel" }],
      "Popover": [{ step: "menus", surface: "[data-slot=popover-content]", face: "panel" }],
      "Date Picker のカレンダー": ["date", "range"].map((step) => ({ step, surface: "[data-slot=date-picker-content]", face: "panel" })),
      "Command": [{ step: "menus", surface: "[data-slot=command]", face: "panel" }, { step: "command", surface: "[data-slot=command-dialog]", face: "panel" }],
      "Tooltip": [{ step: "menus", surface: "[data-slot=tooltip-content]", face: "panel" }],
      "Toast": [{ step: "menus", surface: "[data-slot=toast]", face: "panel" }],
      "Dialog": [{ step: "dialog", surface: "[data-slot=dialog-content]", face: "panel" }],
      "Alert Dialog": [{ step: "alert", surface: "[data-slot=alert-dialog-content]", face: "panel" }],
      "Drawer": [{ step: "drawer", surface: "[data-slot=drawer-popup]", face: "panel" }],
      "Sheet": [{ step: "sheet", surface: "[data-slot=sheet-content]", face: "panel" }],
    },
    control: {
      "Button": [inPage(".bg-primary[data-slot=button]", "tint"), inPage(".bg-destructive[data-slot=button]", "tint"), inPage(".bg-secondary[data-slot=button]", "veil"), inPage(".bg-background[data-slot=button]", "field")],
      "Input": [inPage("input[aria-label=会社名]", "field")],
      "Textarea": [inPage("textarea", "field")],
      "Password Input": [inPage("input[aria-label=パスワード]", "field")],
      "Verification Code Input": [inPage("input[aria-label=確認コード]", "field")],
      "Select": [inPage("[data-slot=select-trigger]", "field")],
      "Combobox": [inPage("[data-slot=combobox-trigger]", "field")],
      "Multi Select": [inPage("[data-slot=multi-select-control]", "field")],
      "Date Picker の入力欄": [inPage("[data-slot=date-picker-input]", "field"), inPage("[data-slot=date-range-from]", "field"), inPage("[data-slot=date-range-to]", "field")],
      "Tabs": [inPage("[data-slot=tabs-list]", "field")],
      "View Switcher": [inPage("[data-slot=view-switcher]", "field")],
      "Switch": [inPage("[data-slot=switch]", "tint")],
      "Checkbox": [inPage("[data-slot=checkbox][aria-label=オフ]", "mark"), inPage("[data-slot=checkbox][aria-label=オン]", "tint")],
      "Radio Group": [inPage("[data-slot=radio-group-item]:not([data-checked])", "mark")],
      "Pagination": [inPage("[data-slot=pagination-link][aria-current]", "tint")],
      "File Upload": [inPage("[data-slot=file-upload-dropzone]", "field")],
    },
  }
  const all = Object.values(parts).flatMap((group) => Object.values(group).flat())
  /** 枠で範囲を示す部品。枠のある Button（縁は面の光）と、読み取り専用の欄を除く */
  const edges = "[data-slot=input], [data-slot=textarea], [data-slot=select-trigger], [data-slot=combobox-trigger], [data-slot=multi-select-control], [data-slot=date-picker-input], [data-slot^=date-range-][data-surface], [data-slot=checkbox]:not([data-checked]), [data-slot=radio-group-item], [role=tab][data-active]"

  type View = { step: string; parts?: string[]; surface?: string; dark?: boolean; behind?: string }
  async function openParts(page: Page) {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, body: (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/glass-harness.tsx") })
    })
    // 4 つの Toast と、部品をすべて含む面が収まる高さ
    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.goto("/ssr.html?part=table")
    await page.waitForFunction(() => "showParts" in window)
  }
  /** ページを読み込み直さずに表示を変える。クリックで開く部品は、開く */
  async function show(page: Page, view: View) {
    await page.evaluate((next) => (window as unknown as { showParts: (view: View) => void }).showParts(next), view)
    await expect(page.locator(`[data-step=${view.step}]`)).toBeAttached()
    const trigger = { multi: "[data-slot=multi-select-trigger]", date: "[data-slot=date-picker-trigger]", range: "[data-slot=date-picker-trigger]" }[view.step]
    if (trigger && (await page.locator(trigger).getAttribute("aria-expanded")) !== "true") await page.locator(trigger).click()
    for (const { surface } of all.filter(({ step }) => step === view.step)) await expect(page.locator(surface).first(), surface).toBeVisible()
    await settled(page.locator("html"))
  }
  const steps = (group: "menu" | "control") => [...new Set(Object.values(parts[group]).flat().map(({ step }) => step))]

  test("the parts below are the parts of the table in glass.md", async ({ browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "文書だけを読むため、1 つの環境で足りる")
    const source = readFileSync(join(import.meta.dirname, "../../docs/web/glass.md"), "utf8")
    for (const [group, names] of Object.entries(parts)) {
      const row = new RegExp(`^\\| \`${group}\` \\| (.+) \\|$`, "m").exec(source)![1]
      expect(row.replace(/（[^）]*）/g, "").split("、"), group).toEqual(Object.keys(names))
    }
  })

  test("each part belongs to its group, and shows the glass", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅 1280px の画面で、すべての部品を並べる")
    await openParts(page)
    for (const [group, other] of [["menu", "control"], ["control", "menu"]] as const) {
      for (const step of steps(group)) {
        await show(page, { step, parts: [other] })
        for (const { surface } of all.filter((part) => part.step === step)) await expect(page.locator(surface).first(), `${surface} with ${other} only`).not.toHaveAttribute("data-surface")
        await show(page, { step, parts: [group] })
        for (const { surface, face } of all.filter((part) => part.step === step)) {
          const target = page.locator(surface).first()
          await expect(target, surface).toHaveAttribute("data-surface", "glass")
          // 面の見え方。部品のクラスの名前が変わって glass.css の指定が効かなくなると、ここで失敗する
          const look = await target.evaluate((el) => { const s = getComputedStyle(el); return { color: s.backgroundColor, image: s.backgroundImage, filter: s.backdropFilter || "none" } })
          const { alpha } = parseColor(look.color)
          if (face === "tint") expect(look.image, surface).toContain("linear-gradient")
          else expect(alpha, `${surface}: ${look.color}`).toBeLessThan(0.9)
          if (face !== "tint") expect(alpha, `${surface}: ${look.color}`).toBeGreaterThan(0.4)
          // Command は Dialog の中では面を持たないが、ここではページに直接置く
          if (face === "mark" || face === "tint") expect(look.filter, surface).toBe("none")
          else expect(look.filter, surface).toContain("blur")
        }
      }
    }
  })

  for (const theme of ["light", "dark"]) {
    test(`on every floating surface text reaches 4.5:1, icons and edges 3:1, over black and white, ${theme}`, async ({ page, browserName, isMobile }) => {
      test.skip(browserName !== "chromium" || isMobile, "WebKit のスクリーンショットは backdrop-filter を描画しない。部品は幅 1280px の画面に並べる")
      test.setTimeout(90_000)
      await openParts(page)
      // 主の色が中間の明るさの製品。リンクの文字は、この色のままでは読めない。ダークの主の色は明るい色のため、そのまま測る
      if (theme === "light") await page.addStyleTag({ content: ":root { --primary: #6d28d9 !important; --primary-foreground: #fff !important }" })
      for (const step of steps("menu")) {
        for (const behind of ["#000", "#fff"]) {
          await show(page, { step, dark: theme === "dark", behind })
          const surfaces = await Promise.all(all.filter((part) => part.step === step).map(async ({ surface }) => (await page.locator(surface).all()).map((target) => ({ surface, target })))).then((found) => found.flat())
          const rects = await Promise.all(surfaces.map(({ target }) => target.boundingBox().then((box) => box!)))
          // 重なると、背後がほかの面になり、最も厳しい条件で測れない
          for (const [i, a] of rects.entries()) {
            expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= 1280 && a.y + a.height <= 1000, `${surfaces[i].surface} lies in the window`).toBe(true)
            for (const [j, b] of rects.slice(i + 1).entries()) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${surfaces[i].surface} and ${surfaces[i + 1 + j].surface}`).toBe(true)
          }
          for (const { surface, target } of surfaces) {
            const results = await worstContrast(page, target, edges)
            expect(results.length, surface).toBeGreaterThan(0)
            for (const { text, limit, ratio } of results) expect.soft(ratio, `${behind}, ${surface}: ${text}`).toBeGreaterThanOrEqual(limit)
          }
        }
      }
    })

    test(`controls on the page reach 4.5:1, icons and edges 3:1, ${theme}`, async ({ page, browserName, isMobile }) => {
      test.skip(browserName !== "chromium" || isMobile, "WebKit のスクリーンショットは backdrop-filter を描画しない。部品は幅 1280px の画面に並べる")
      await openParts(page)
      await show(page, { step: "controls", dark: theme === "dark", behind: "var(--background)" })
      const results = await worstContrast(page, page.getByTestId("controls"), edges)
      expect(results.filter(({ text }) => text.startsWith("edge")).length).toBeGreaterThan(10)
      for (const text of ["主", "副", "枠", "リンク", "削除"]) expect(results.map((result) => result.text)).toContain(text)
      for (const { text, limit, ratio } of results) expect.soft(ratio, text).toBeGreaterThanOrEqual(limit)
    })
  }

  test("in a table no part filters its backdrop", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅 1280px の画面で、すべての部品を並べる")
    await openParts(page)
    await show(page, { step: "table" })
    const filters = await page.getByTestId("cell").locator("[data-surface=glass]").evaluateAll((found) => found.map((el) => `${(el as HTMLElement).dataset.slot} ${getComputedStyle(el).backdropFilter || "none"}`))
    expect(filters.length).toBeGreaterThan(15)
    expect(filters.filter((value) => !value.endsWith(" none"))).toEqual([])
  })

  test.describe("order over a field", () => {
    // 幅 1280px の画面に、ガラスの欄を 34 個並べる。Linux の WebKit は、これを CPU で描く。スマートフォンの画素の密度（3 倍）では、
    // ガラスの Dialog の 2 フレームに 5 秒を超える時間がかかり、settled が終わらない。重なりの順は、画素の密度によらない
    test.use({ deviceScaleFactor: 1 })

    // 入力欄より前にある要素は、backdrop-filter のある入力欄に覆われると、ぼけて見えなくなる。Playwright の WebKit は、画像に
    // backdrop-filter を描かないため、画像では確かめられない。elementsFromPoint は、描く順の逆の順（手前から奥）で要素を返す
    // （CSSOM View）ため、アイコンが入力欄より先にあれば、アイコンは入力欄の上に描かれ、ぼかしの対象にならない
    test("an element placed over a field and before it in the document is painted above or below the field as on the opaque surface", async ({ page, browserName }) => {
      await openParts(page)
      const marks = page.getByTestId("overlaid").locator(".absolute:not(input)")
      /** 欄と重なる要素ごとの、その欄との重なり。欄は、要素の中心を含むもの */
      const read = () => marks.evaluateAll((all) =>
        (all as HTMLElement[]).map((mark) => {
          mark.scrollIntoView({ block: "center" })
          mark.style.pointerEvents = "auto"
          const { x, y, width, height } = mark.getBoundingClientRect(), at = [x + width / 2, y + height / 2] as const
          const root = mark.closest("[data-testid=overlaid]")!.getBoundingClientRect()
          const field = [...mark.parentElement!.querySelectorAll("input, textarea, [role=combobox]")].find((el) => { const r = el.getBoundingClientRect(); return r.left < at[0] && at[0] < r.right && r.top < at[1] && at[1] < r.bottom })!
          const stack = document.elementsFromPoint(...at)
          const of = (el: Element) => stack.findIndex((found) => el.contains(found))
          mark.style.pointerEvents = ""
          const { zIndex, opacity, filter } = getComputedStyle(mark)
          return { name: field.getAttribute("aria-label")!, icon: mark.matches("svg, span"), over: of(mark) < 0 || of(field) < 0 ? "not found" : of(mark) < of(field) ? "above" : "below", zIndex, opacity, filter, filtered: (getComputedStyle(field).backdropFilter || "none") !== "none", box: [x - root.x, y - root.y, width, height] }
        }))
      // 標準の面での重なり。無効な欄は半透明（opacity-50）のため、位置を指定した欄は DOM の順のため、前の要素を覆う
      const expected = {
        "会社名で検索": "above", "行き先": "above", "備考": "above", "地域": "above", "担当の地域": "above",
        "無効な hidden の input の後の欄": "above", "absolute の file の input の後の欄": "above", "無効な欄": "below", "間に要素がある無効な欄": "below",
        "無効な Select": "below", "fieldset の Input": "below", "fieldset の Textarea": "below",
        "fieldset の 1 つ目の Input": "below", "fieldset の 2 つ目の Select": "above", "fieldset の 1 つ目の Textarea": "below", "fieldset の 2 つ目の Combobox": "above",
        "無効、有効の順の 1": "below", "無効、有効の順の 2": "above", "有効、無効の順の 1": "above", "有効、無効の順の 2": "below",
        "無効な Textarea、その後に欄": "below", "Textarea の後の欄": "above", "無効な Select、その後に欄": "below", "Select の後の欄": "above", "標準の面の無効な欄、その後に欄": "below", "標準の面の後の欄": "above",
        "relative の欄": "below", "absolute の欄": "below", "fixed の欄": "below", "sticky の欄": "below",
        "relative の欄、その後に欄": "below", "absolute の欄、その後に欄": "below", "fixed の欄、その後に欄": "below", "sticky の欄、その後に欄": "below",
      }
      const over = (found: Awaited<ReturnType<typeof read>>) => Object.fromEntries(found.map(({ name, over }) => [name, over]))
      /** 上に描く要素だけに z-index が付き、薄さは変わらない */
      const layers = (found: Awaited<ReturnType<typeof read>>) => found.map(({ name, zIndex, opacity, filter }) => ({ name, zIndex, opacity, filter }))
      const plain = (raised: boolean) => Object.entries(expected).map(([name, side]) => ({ name, zIndex: raised && side === "above" ? "1" : "auto", opacity: "1", filter: "none" }))
      /** アイコンの線の、最も暗い点の明るさ（0〜255）。ぼけると、線の色が周りに広がり、明るくなる */
      const darkest = async (found: Awaited<ReturnType<typeof read>>) => {
        const icons = found.filter(({ icon }) => icon)
        const shot = (await page.getByTestId("overlaid").screenshot({ scale: "css" })).toString("base64")
        const values = await page.evaluate(async ({ shot, boxes }) => {
          const image = new Image()
          image.src = `data:image/png;base64,${shot}`
          await image.decode()
          const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d", { willReadFrequently: true })!
          context.drawImage(image, 0, 0)
          return boxes.map(([x, y, width, height]) => Math.min(...context.getImageData(Math.floor(x), Math.floor(y), Math.ceil(width), Math.ceil(height)).data.filter((_, at) => at % 4 === 1)))
        }, { shot, boxes: icons.map(({ box }) => box) })
        return icons.map(({ name }, i) => ({ name, value: values[i] }))
      }

      await show(page, { step: "overlaid", parts: ["menu"] })
      const solid = await read()
      expect(over(solid)).toEqual(expected)
      expect(layers(solid)).toEqual(plain(false))
      expect(solid.filter(({ filtered }) => filtered)).toEqual([])
      const solidDarkest = browserName === "chromium" ? await darkest(solid) : []

      await show(page, { step: "overlaid", parts: ["control"] })
      const glass = await read()
      expect(over(glass)).toEqual(expected)
      expect(layers(glass)).toEqual(plain(true))
      expect(glass.filter(({ filtered }) => !filtered).map(({ name }) => name)).toEqual(["標準の面の無効な欄、その後に欄"])
      expect(glass.map(({ box }) => box)).toEqual(solid.map(({ box }) => box))
      if (browserName === "chromium") {
        expect(solidDarkest).toHaveLength(26)
        // 上に描くアイコンは、標準の面と同じ色になる。無効な欄の下のアイコンは、ぼけた色が半分重なり、少し明るくなる（196 と 182）。
        // 見えない場合と、薄くならない場合は、50 以上違う
        for (const [i, { name, value }] of (await darkest(glass)).entries()) expect(Math.abs(value - solidDarkest[i].value), `${name}: ${value}, opaque surface ${solidDarkest[i].value}`).toBeLessThan(expected[name as keyof typeof expected] === "above" ? 12 : 25)
      }

      // 製品が z-index のクラスで決めた重なりは変えない
      await marks.nth(1).evaluate((el) => el.classList.add("z-10"))
      expect(await css(marks.nth(1), "z-index")).toBe("10")
      // 面の中と表の中の入力欄は、背後をぼかさない。固定した列や操作の上にアイコンが出ないよう、重なりを変えない
      for (const step of ["overlaid-table", "overlaid-dialog"]) {
        await show(page, { step, parts: ["menu", "control"] })
        const inside = await read()
        expect(over(inside), step).toEqual(expected)
        expect(layers(inside), step).toEqual(plain(false))
        expect(inside.filter(({ filtered }) => filtered), step).toEqual([])
      }
    })
  })

  test("a Dialog shows the colour behind it as a menu does, although the page is darkened", async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== "chromium" || isMobile, "WebKit のスクリーンショットは backdrop-filter を描画しない。部品は幅 1280px の画面に並べる")
    await openParts(page)
    for (const behind of ["#3b6ea5", "#808080", "#fff"]) {
      // 面の左上の、文字のない余白
      const face = async (surface: string) => {
        const { x, y } = (await page.locator(surface).boundingBox())!
        const shot = (await page.screenshot({ scale: "css", clip: { x: Math.round(x) + 18, y: Math.round(y) + 9, width: 1, height: 1 } })).toString("base64")
        return page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d")!
          context.drawImage(image, 0, 0)
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
        }, shot)
      }
      await show(page, { step: "menus", behind })
      const menu = await face("[data-slot=popover-content]")
      await show(page, { step: "dialog", behind })
      const dialog = await face("[data-slot=dialog-content]")
      for (const i of [0, 1, 2]) expect(Math.abs(dialog[i] - menu[i]), `${behind}: ${dialog} / ${menu}`).toBeLessThanOrEqual(8)
    }
  })

  for (const [step, slot] of [["actions", "dialog-content"], ["sheet-actions", "sheet-content"]] as const) {
    test(`${slot}: sticky FormActions end the panel with an opaque strip, and keep their position`, async ({ page, isMobile }) => {
      test.skip(isMobile, "固定するのは、画面の幅が 640px 以上のとき")
      await openParts(page)
      // 内容が収まらず、固定した操作ボタンの下をスクロールする高さ
      await page.setViewportSize({ width: 1280, height: 640 })
      const layout = async () => {
        await page.getByTestId("scroll").evaluate((el) => { el.scrollTop = 150 })
        return page.getByTestId("scroll").evaluate((el) => {
          const { x, y, width, height } = el.querySelector("[data-slot=form-actions]")!.getBoundingClientRect()
          return [el.scrollTop, el.scrollWidth - el.clientWidth, el.scrollHeight, x, y, width, height]
        })
      }
      for (const dark of [false, true]) {
        await show(page, { step, dark, surface: "solid" })
        const solid = await layout()
        expect(solid[0], "the content scrolls below the strip").toBe(150)
        await show(page, { step, dark, behind: "#2563eb" })
        expect(await layout()).toEqual(solid)
        const panel = (await page.locator(`[data-slot=${slot}]`).boundingBox())!
        const [, , , , top, , height] = solid
        // 左右の端の近く、固定した範囲の下端、面の下の余白（角の丸みと縁の光を除く）
        const points = [[panel.x + 6, top + height / 2], [panel.x + panel.width - 6, top + height / 2], [panel.x + panel.width / 4, top + 8], [panel.x + 40, top + height - 2], [panel.x + 40, panel.y + panel.height - 12]]
        const popover = parseColor(await page.evaluate(() => { const el = document.body.appendChild(document.createElement("i")); el.style.color = "var(--popover)"; const { color } = getComputedStyle(el); el.remove(); return color })).rgb
        const shot = (await page.screenshot({ scale: "css" })).toString("base64")
        const colors = await page.evaluate(async ({ shot, points }) => {
          const image = new Image()
          image.src = `data:image/png;base64,${shot}`
          await image.decode()
          const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d", { willReadFrequently: true })!
          context.drawImage(image, 0, 0)
          return points.map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3))
        }, { shot, points })
        for (const [i, color] of colors.entries()) for (const k of [0, 1, 2]) expect(Math.abs(color[k] - popover[k]), `${dark ? "dark" : "light"}, ${points[i]}: ${color} / ${popover}`).toBeLessThanOrEqual(6)
      }
    })
  }

  test("surface=solid reaches the field and its panel, the Command dialog and the file button", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅 1280px の画面で、すべての部品を並べる")
    await openParts(page)
    for (const [step, targets] of Object.entries({ combobox: "[data-slot=combobox-trigger], [data-slot=combobox-content]", multi: "[data-slot=multi-select-control], [data-slot=combobox-content]", date: "[data-slot=date-picker-input], [data-slot=date-picker-content]", range: "[data-slot=date-range-from], [data-slot=date-range-to], [data-slot=date-picker-content]", command: "[data-slot=command-dialog], [data-slot=command]", upload: "[data-step=upload] button" })) {
      for (const surface of [undefined, "solid"]) {
        await show(page, { step, surface })
        const found = await page.locator(targets).evaluateAll((elements) => elements.map((el) => (el as HTMLElement).dataset.surface))
        expect(found, step).toEqual(targets.split(",").map(() => (surface ? undefined : "glass")))
      }
    }
  })
})

test.describe("before React has started", () => {
  for (const theme of ["light", "dark"]) {
    test(`reduced transparency: the first picture is opaque and without a filter, ${theme}`, async ({ page, isMobile }) => {
      test.skip(isMobile, "CSS の指定は画面の幅で変わらない")
      // サーバーが描画した画面と同じ状態にする。GlassProvider には設定を伝えず、CSS だけが設定を受け取る
      await page.addInitScript(() => {
        const original = window.matchMedia.bind(window)
        window.matchMedia = (query) => original(query.includes("prefers-reduced-transparency") ? "not all" : query)
      })
      const session = await page.context().newCDPSession(page)
      await openGlass(page)
      await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), theme === "dark")
      const read = () => page.locator("[data-surface=glass]").evaluateAll((all) => all.map((el) => { const s = getComputedStyle(el); return { slot: (el as HTMLElement).dataset.slot, color: s.backgroundColor, filter: s.backdropFilter || "none" } }))
      const opaque = (faces: Awaited<ReturnType<typeof read>>) => faces.filter(({ color, filter }) => parseColor(color).alpha === 1 && filter === "none").length
      await page.getByTestId("glass-menus").getByRole("button", { name: "絞り込み", exact: true }).click()
      await settled(page.locator("body"))
      const glass = await read()
      expect(glass.length).toBeGreaterThan(10)
      expect(opaque(glass)).toBeLessThan(glass.length)
      await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] })
      await settled(page.locator("body"))
      const reduced = await read()
      expect(reduced.length).toBe(glass.length)
      // ghost の Button は、標準の面でも背景を持たない
      expect(reduced.filter(({ color, filter }) => { const { alpha } = parseColor(color); return (alpha > 0 && alpha < 1) || filter !== "none" })).toEqual([])
    })
  }

  test("a browser without backdrop-filter: every rule for the glass stands in @supports", async ({ page }) => {
    await openGlass(page)
    const outside = await page.evaluate(() => {
      const found: string[] = []
      let inside = 0
      const walk = (rules: CSSRuleList, guarded: boolean) => {
        for (const rule of rules) {
          const next = guarded || (rule instanceof CSSSupportsRule && rule.conditionText.includes("backdrop-filter"))
          // 透明を減らす設定の指定は、値を不透明にするだけのため、除く
          if (rule instanceof CSSMediaRule && rule.conditionText.includes("prefers-reduced-transparency")) continue
          if (rule instanceof CSSStyleRule && rule.selectorText.includes("data-surface")) { if (next) inside++; else found.push(rule.selectorText) }
          if ("cssRules" in rule) walk(rule.cssRules as CSSRuleList, next)
        }
      }
      for (const sheet of document.styleSheets) walk(sheet.cssRules, false)
      return { found, inside }
    })
    expect(outside.inside).toBeGreaterThan(20)
    expect(outside.found).toEqual([])
  })
})
