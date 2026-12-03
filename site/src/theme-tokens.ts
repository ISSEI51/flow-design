import foundationCss from "../../registry/foundation/theme.css?raw"
import siteCss from "./style.css?raw"

export const colorNames = [
  "background", "foreground", "card", "card-foreground", "popover", "popover-foreground",
  "primary", "primary-foreground", "secondary", "secondary-foreground", "muted", "muted-foreground",
  "accent", "accent-foreground", "border", "border-strong", "input", "ring",
  "destructive", "destructive-foreground", "success", "success-foreground", "warning", "warning-foreground",
  "info", "info-foreground", "chart-1", "chart-2", "chart-3", "chart-4", "chart-5",
  "sidebar", "sidebar-foreground", "sidebar-primary", "sidebar-primary-foreground", "sidebar-accent",
  "sidebar-accent-foreground", "sidebar-border", "sidebar-ring",
] as const
export type ColorName = typeof colorNames[number]
export type Mode = "light" | "dark"
export type ColorMap = Record<ColorName, string>
export const fontOptions = [
  { id: "system", value: 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"' },
  { id: "arial", value: "Arial, sans-serif" },
  { id: "serif", value: "Georgia, serif" },
  { id: "mono", value: "ui-monospace, monospace" },
] as const
export type FontId = typeof fontOptions[number]["id"]
export type ThemeSettings = { light: ColorMap; dark: ColorMap; radius: number; font: FontId }
export const storageKey = "flow-design-theme-builder-v1"
const hex = /^#[0-9a-f]{6}$/i
const radiusNames = ["xs", "sm", "md", "lg", "xl", "2xl"] as const
const baseRadius = [0.25, 0.5, 0.75, 0.875, 1.25, 1.5]

function declarations(css: string, selector: string): Record<string, string> {
  const escaped = selector === ":root" ? ":root" : "\\.dark"
  const result: Record<string, string> = {}
  for (const block of css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g"))) {
    for (const match of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) result[match[1]] = match[2].trim()
  }
  return result
}
const foundation = declarations(foundationCss, ":root")
const darkSite = declarations(siteCss, ".dark")
function resolveColor(name: string, source: Record<string, string>, stack: string[] = []): string {
  if (stack.includes(name)) throw new Error(`Circular token: ${name}`)
  const value = source[name]
  if (!value) throw new Error(`Missing token: ${name}`)
  const reference = /^var\((--[\w-]+)\)$/.exec(value)
  return reference ? resolveColor(reference[1], source, [...stack, name]) : value
}
function colorMap(source: Record<string, string>): ColorMap {
  return Object.fromEntries(colorNames.map((name) => {
    const value = resolveColor(`--${name}`, source)
    if (!hex.test(value)) throw new Error(`Unsupported source color: ${name}=${value}`)
    return [name, value.toLowerCase()]
  })) as ColorMap
}
const light = colorMap(foundation)
const dark = colorMap({ ...foundation, ...darkSite })
// The Registry defines light values only. Dark status and chart defaults are explicit choices for this builder.
Object.assign(dark, {
  destructive: "#ff8585", "destructive-foreground": "#151515",
  success: "#65d992", "success-foreground": "#151515",
  warning: "#ffca75", "warning-foreground": "#151515",
  info: "#86b6ff", "info-foreground": "#151515",
  input: "#888888",
  "chart-1": "#6aafff", "chart-2": "#168a42", "chart-3": "#ffc266", "chart-4": "#945ac3", "chart-5": "#e879a0",
  sidebar: "#272727", "sidebar-foreground": "#f5f5f5", "sidebar-primary": "#ededed",
  "sidebar-primary-foreground": "#202020", "sidebar-accent": "#303030",
  "sidebar-accent-foreground": "#f5f5f5", "sidebar-border": "#888888", "sidebar-ring": "#f5f5f5",
})
export function defaultSettings(): ThemeSettings {
  return { light: { ...light }, dark: { ...dark }, radius: 0.875, font: "system" }
}
function validMap(value: unknown): value is ColorMap {
  return !!value && typeof value === "object" && colorNames.every((name) => typeof (value as Record<string, unknown>)[name] === "string" && hex.test((value as Record<string, string>)[name]))
}
export function validSettings(value: unknown): value is ThemeSettings {
  if (!value || typeof value !== "object") return false
  const data = value as Record<string, unknown>
  return validMap(data.light) && validMap(data.dark) && typeof data.radius === "number" && Number.isFinite(data.radius) && data.radius >= 0.25 && data.radius <= 1.125 && fontOptions.some((option) => option.id === data.font)
}
export function loadSettings(): ThemeSettings {
  try { const stored = localStorage.getItem(storageKey); if (stored) { const data: unknown = JSON.parse(stored); if (validSettings(data)) return data } } catch { /* storage may be denied */ }
  return defaultSettings()
}
export function saveSettings(settings: ThemeSettings): void {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)) } catch { /* editing still works without storage */ }
}
export function clearSettings(): void {
  try { localStorage.removeItem(storageKey) } catch { /* storage may be denied */ }
}
export function radiusTokens(radius: number): Record<string, string> {
  return Object.fromEntries(radiusNames.map((name, index) => [`--fd-radius-${name}`, `${Number((baseRadius[index] * radius / 0.875).toFixed(3))}rem`]))
}
export function previewTokens(settings: ThemeSettings, mode: Mode): Record<string, string> {
  const colors = Object.fromEntries(colorNames.map((name) => [`--${name}`, settings[mode][name]]))
  return { ...colors, ...radiusTokens(settings.radius), "--radius": `${settings.radius}rem`, "--fd-font-sans": fontOptions.find((item) => item.id === settings.font)!.value }
}
export function exportCss(settings: ThemeSettings): string {
  const lines = (mode: Mode) => colorNames.map((name) => {
    // Keep the Registry's primitive-to-semantic references when a light value was not edited.
    const value = mode === "light" && settings.light[name] === light[name] ? foundation[`--${name}`] : settings[mode][name]
    return `  --${name}: ${value};`
  }).join("\n")
  const common = Object.entries(radiusTokens(settings.radius)).map(([name, value]) => `  ${name}: ${value};`).join("\n")
  const font = fontOptions.find((item) => item.id === settings.font)!.value
  return `/* Flow Design Theme Builder; import after registry/foundation/theme.css */\n:root {\n${lines("light")}\n${common}\n  --radius: var(--fd-radius-lg);\n  --fd-font-sans: ${font};\n}\n\n.dark {\n${lines("dark")}\n}\n`
}

function rgb(value: string): number[] { return [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16)) }
function luminance(value: string): number {
  const [r, g, b] = rgb(value).map((byte) => { const c = byte / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}
export type ContrastResult = { a: ColorName; b: ColorName; ratio: number; required: number; pass: boolean; suggestion: string }
const checks: Array<[ColorName, ColorName, number]> = [
  ["primary-foreground", "primary", 4.5], ["foreground", "background", 4.5],
  ["muted-foreground", "muted", 4.5], ["muted-foreground", "background", 4.5],
  ["input", "background", 3], ["input", "muted", 3], ["ring", "background", 3], ["ring", "muted", 3],
  ["destructive-foreground", "destructive", 4.5], ["destructive", "background", 4.5],
  ["destructive", "muted", 4.5],
  ["success-foreground", "success", 4.5], ["success", "background", 4.5],
  ["success", "muted", 4.5],
  ["warning-foreground", "warning", 4.5], ["warning", "background", 4.5],
  ["warning", "muted", 4.5],
  ["info-foreground", "info", 4.5], ["info", "background", 4.5],
  ["info", "muted", 4.5],
  ["border-strong", "background", 3], ["border-strong", "muted", 3],
  ["sidebar-foreground", "sidebar", 4.5], ["sidebar-accent-foreground", "sidebar-accent", 4.5],
  ["ring", "sidebar", 3],
  ["chart-1", "background", 3], ["chart-2", "background", 3], ["chart-3", "background", 3],
  ["chart-4", "background", 3], ["chart-5", "background", 3],
  ["chart-1", "muted", 3], ["chart-2", "muted", 3], ["chart-3", "muted", 3],
  ["chart-4", "muted", 3], ["chart-5", "muted", 3],
]
export function contrastResults(colors: ColorMap): ContrastResult[] {
  return checks.map(([a, b, required]) => {
    const ratio = contrast(colors[a], colors[b])
    return { a, b, required, ratio, pass: ratio >= required, suggestion: `Adjust --${a} or --${b} until the ratio reaches ${required}:1` }
  })
}

// Keep the chart-series math and thresholds aligned with scripts/tokens/check-contrast.mjs.
// The CLI remains the authoritative check for exported CSS; this gives immediate editor feedback.
const linear = (byte: number) => { const value = byte / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }
const gamma = (value: number) => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)
function lab(color: number[]): number[] {
  const [r, g, b] = color.map(linear)
  const f = (value: number) => value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const rad = (degrees: number) => degrees * Math.PI / 180
function deltaE2000([l1, a1, b1]: number[], [l2, a2, b2]: number[]): number {
  const meanChroma = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const g = 0.5 * (1 - Math.sqrt(meanChroma ** 7 / (meanChroma ** 7 + 25 ** 7)))
  const a1p = (1 + g) * a1, a2p = (1 + g) * a2
  const c1 = Math.hypot(a1p, b1), c2 = Math.hypot(a2p, b2)
  const h1 = (Math.atan2(b1, a1p) * 180 / Math.PI + 360) % 360
  const h2 = (Math.atan2(b2, a2p) * 180 / Math.PI + 360) % 360
  let dh = c1 * c2 === 0 ? 0 : h2 - h1
  if (dh > 180) dh -= 360
  else if (dh < -180) dh += 360
  const dl = l2 - l1, dc = c2 - c1, dH = 2 * Math.sqrt(c1 * c2) * Math.sin(rad(dh / 2))
  const meanLightness = (l1 + l2) / 2, meanAdjustedChroma = (c1 + c2) / 2
  let meanHue = (h1 + h2) / 2
  if (c1 * c2 && Math.abs(h1 - h2) > 180) meanHue += 180
  const t = 1 - 0.17 * Math.cos(rad(meanHue - 30)) + 0.24 * Math.cos(rad(2 * meanHue)) + 0.32 * Math.cos(rad(3 * meanHue + 6)) - 0.2 * Math.cos(rad(4 * meanHue - 63))
  const rc = 2 * Math.sqrt(meanAdjustedChroma ** 7 / (meanAdjustedChroma ** 7 + 25 ** 7))
  const sl = 1 + 0.015 * (meanLightness - 50) ** 2 / Math.sqrt(20 + (meanLightness - 50) ** 2)
  const sc = 1 + 0.045 * meanAdjustedChroma, sh = 1 + 0.015 * meanAdjustedChroma * t
  const rt = -Math.sin(rad(2 * 30 * Math.exp(-(((meanHue - 275) / 25) ** 2)))) * rc
  return Math.sqrt((dl / sl) ** 2 + (dc / sc) ** 2 + (dH / sh) ** 2 + rt * (dc / sc) * (dH / sh))
}
const cvd = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
function simulate(color: number[], matrix: number[][]): number[] {
  const channels = color.map(linear)
  return matrix.map((row) => gamma(Math.min(1, Math.max(0, row[0] * channels[0] + row[1] * channels[1] + row[2] * channels[2]))))
}
export type ChartResult = { a: ColorName; b: ColorName; minDeltaE: number; lightness: number; pass: boolean; primary: boolean }
export function chartResults(colors: ColorMap): ChartResult[] {
  const results: ChartResult[] = []
  for (let i = 1; i <= 5; i++) for (let j = i + 1; j <= 5; j++) {
    const a = `chart-${i}` as ColorName, b = `chart-${j}` as ColorName
    const rgbA = rgb(colors[a]), rgbB = rgb(colors[b])
    const delta = [
      deltaE2000(lab(rgbA), lab(rgbB)),
      ...Object.values(cvd).map((matrix) => deltaE2000(lab(simulate(rgbA, matrix)), lab(simulate(rgbB, matrix)))),
    ]
    const minDeltaE = Math.min(...delta)
    const lightness = Math.abs(lab(rgbA)[0] - lab(rgbB)[0])
    const primary = j <= 3
    results.push({ a, b, minDeltaE, lightness, primary, pass: primary ? minDeltaE >= 20 && lightness >= 8 : minDeltaE >= 15 || lightness >= 10 })
  }
  return results
}
