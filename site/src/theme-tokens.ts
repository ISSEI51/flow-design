import foundationCss from "../../registry/foundation/theme.css?raw"
import siteCss from "./style.css?raw"
import { evaluateChartPair, evaluateContrastPair, hex as parseHex, pairs, type ContrastPair } from "../../scripts/tokens/contrast-core.mjs"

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
export type ThemeSettings = { light: ColorMap; dark: ColorMap; edited: Record<Mode, ColorName[]>; radius: number; font: FontId }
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
  return { light: { ...light }, dark: { ...dark }, edited: { light: [], dark: [] }, radius: 0.875, font: "system" }
}
function validMap(value: unknown): value is ColorMap {
  return !!value && typeof value === "object" && colorNames.every((name) => typeof (value as Record<string, unknown>)[name] === "string" && hex.test((value as Record<string, string>)[name]))
}
type StoredSettings = Omit<ThemeSettings, "edited"> & { edited?: ThemeSettings["edited"] }
function validEdited(value: unknown): value is ThemeSettings["edited"] {
  if (!value || typeof value !== "object") return false
  return (["light", "dark"] as const).every((mode) => {
    const names = (value as Record<Mode, unknown>)[mode]
    return Array.isArray(names) && names.length <= colorNames.length &&
      names.every((name) => colorNames.includes(name as ColorName)) &&
      new Set(names).size === names.length
  })
}
export function validSettings(value: unknown): value is StoredSettings {
  if (!value || typeof value !== "object") return false
  const data = value as Record<string, unknown>
  return validMap(data.light) && validMap(data.dark) &&
    (data.edited === undefined || validEdited(data.edited)) &&
    typeof data.radius === "number" && Number.isFinite(data.radius) && data.radius >= 0.25 && data.radius <= 1.125 &&
    fontOptions.some((option) => option.id === data.font)
}
export function loadSettings(): ThemeSettings {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored) {
      const data: unknown = JSON.parse(stored)
      if (validSettings(data)) return {
        ...data,
        edited: data.edited ?? {
          light: colorNames.filter((name) => data.light[name] !== light[name]),
          dark: colorNames.filter((name) => data.dark[name] !== dark[name]),
        },
      }
    }
  } catch { /* storage may be denied */ }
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
export function editColor(settings: ThemeSettings, mode: Mode, name: ColorName, value: string): ThemeSettings {
  return { ...settings, [mode]: { ...settings[mode], [name]: value }, edited: { ...settings.edited, [mode]: [...new Set([...settings.edited[mode], name])] } }
}
function sourceValue(settings: ThemeSettings, mode: Mode, name: ColorName): string {
  if (settings.edited[mode].includes(name)) return settings[mode][name]
  const original = foundation[`--${name}`]
  if (mode === "light") return original
  const reference = /^var\(--([\w-]+)\)$/.exec(original)?.[1] as ColorName | undefined
  if (reference && colorNames.includes(reference) && dark[name] === dark[reference]) return original
  return dark[name]
}
export function effectiveColors(settings: ThemeSettings, mode: Mode): ColorMap {
  const cache = new Map<ColorName, string>()
  const resolve = (name: ColorName, stack: ColorName[] = []): string => {
    if (stack.includes(name)) throw new Error(`Circular theme token: ${[...stack, name].join(" -> ")}`)
    const cached = cache.get(name)
    if (cached) return cached
    const value = sourceValue(settings, mode, name)
    const reference = /^var\(--([\w-]+)\)$/.exec(value)?.[1]
    const resolved = reference && colorNames.includes(reference as ColorName)
      ? resolve(reference as ColorName, [...stack, name])
      : reference ? resolveColor(`--${reference}`, foundation) : value
    if (!hex.test(resolved)) throw new Error(`Unsupported theme color: ${name}=${resolved}`)
    cache.set(name, resolved)
    return resolved
  }
  return Object.fromEntries(colorNames.map((name) => [name, resolve(name)])) as ColorMap
}
export function previewTokens(settings: ThemeSettings, mode: Mode): Record<string, string> {
  const resolved = effectiveColors(settings, mode)
  const colors = Object.fromEntries(colorNames.map((name) => [`--${name}`, resolved[name]]))
  return { ...colors, ...radiusTokens(settings.radius), "--radius": `${settings.radius}rem`, "--fd-font-sans": fontOptions.find((item) => item.id === settings.font)!.value }
}
export function exportCss(settings: ThemeSettings): string {
  const lines = (mode: Mode) => colorNames.map((name) => {
    const value = sourceValue(settings, mode, name)
    return `  --${name}: ${value};`
  }).join("\n")
  const common = Object.entries(radiusTokens(settings.radius)).map(([name, value]) => `  ${name}: ${value};`).join("\n")
  const font = fontOptions.find((item) => item.id === settings.font)!.value
  return `/* Flow Design Theme Builder; import after registry/foundation/theme.css */\n:root {\n${lines("light")}\n${common}\n  --radius: var(--fd-radius-lg);\n  --fd-font-sans: ${font};\n}\n\n.dark {\n${lines("dark")}\n}\n`
}


export type ColorSuggestion = { name: ColorName; color: string; covers: string[] }
export type ContrastResult = { a: string; b: string; ratio: number; required: number; pass: boolean; suggestion: ColorSuggestion | null }
const tokenFrom = (colors: ColorMap) => (name: string) => parseHex(colors[name as ColorName], `--${name}`)
function pairPass(pair: ContrastPair, colors: ColorMap): boolean {
  return evaluateContrastPair(pair, tokenFrom(colors), tokenFrom(colors)("background")).pass
}
function rgb(value: string): number[] { return parseHex(value, "candidate") }
function hexColor(channels: number[]): string { return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}` }
function candidateColors(current: string): string[] {
  const original = rgb(current)
  const values: string[] = []
  for (let step = 1; step <= 255; step++) for (const limit of [0, 255]) {
    values.push(hexColor(original.map((channel) => channel + (limit - channel) * step / 255)))
  }
  return [...new Set(values)]
}
function distance(a: string, b: string): number {
  const first = rgb(a), second = rgb(b)
  return Math.hypot(...first.map((channel, index) => channel - second[index]))
}
function findContrastSuggestion(pair: ContrastPair, colors: ColorMap): ColorSuggestion | null {
  const [fg, bg] = pair
  const primary = fg === "primary-foreground" && bg.startsWith("primary")
  const target = primary ? "primary" : fg.startsWith("ring/") ? "ring" : fg as ColorName
  if (!colorNames.includes(target)) return null
  const relevant = primary ? pairs.filter(([foreground, background]) => foreground === "primary-foreground" && background.startsWith("primary")) : [pair]
  const current = colors[target]
  const candidates = candidateColors(current).filter((color) => {
    const next = { ...colors, [target]: color }
    return relevant.every((check) => pairPass(check, next))
  })
  if (!candidates.length) return null
  candidates.sort((a, b) => distance(a, current) - distance(b, current))
  return { name: target, color: candidates[0], covers: relevant.map(([, background]) => background) }
}
export function contrastResults(colors: ColorMap): ContrastResult[] {
  const token = tokenFrom(colors)
  const page = token("background")
  const suggestions = new Map<string, ColorSuggestion | null>()
  return pairs.map((pair) => {
    const [a, b, required] = pair
    const { ratio, pass } = evaluateContrastPair(pair, token, page)
    const key = a === "primary-foreground" && b.startsWith("primary") ? "primary-filled" : `${a}/${b}`
    if (!pass && !suggestions.has(key)) suggestions.set(key, findContrastSuggestion(pair, colors))
    return { a, b, required, ratio, pass, suggestion: pass ? null : suggestions.get(key) ?? null }
  })
}

export type ChartResult = { a: ColorName; b: ColorName; minDeltaE: number; lightness: number; pass: boolean; primary: boolean; suggestion: ColorSuggestion | null }
function findChartSuggestion(i: number, j: number, colors: ColorMap): ColorSuggestion | null {
  const name = `chart-${j}` as ColorName
  const current = colors[name]
  const channel = [0, 51, 102, 153, 204, 255]
  const palette = [light[name], dark[name], ...channel.flatMap((r) => channel.flatMap((g) => channel.map((b) => hexColor([r, g, b]))))]
  const candidates = [...new Set(palette)].filter((value) => {
    const next = { ...colors, [name]: value }
    const token = tokenFrom(next)
    if (!evaluateChartPair(i, j, token).pass) return false
    return pairs.filter(([fg]) => fg === name).every((pair) => pairPass(pair, next))
  })
  if (!candidates.length) return null
  candidates.sort((a, b) => distance(a, current) - distance(b, current))
  return { name, color: candidates[0], covers: [`chart-${i}/chart-${j}`] }
}
export function chartResults(colors: ColorMap): ChartResult[] {
  const token = tokenFrom(colors)
  const results: ChartResult[] = []
  for (let i = 1; i <= 5; i++) for (let j = i + 1; j <= 5; j++) {
    const { minDeltaE, lightness, primary, pass } = evaluateChartPair(i, j, token)
    results.push({ a: `chart-${i}` as ColorName, b: `chart-${j}` as ColorName, minDeltaE, lightness, primary, pass, suggestion: pass ? null : findChartSuggestion(i, j, colors) })
  }
  return results
}
