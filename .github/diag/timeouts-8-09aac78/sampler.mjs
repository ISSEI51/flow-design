#!/usr/bin/env node
// 一時的な診断（task_8e6d618e85b2、非出荷）。d7cf292 の sampler.mjs（task_d042032eb47d と同じ内容）に、Chromium のプロセスの分類を加えた。
// 機械全体と、WebKit・Chromium・Vite・Playwright のプロセスの CPU とメモリを、一定の間隔で記録する。
// 使い方: node sampler.mjs <samples.jsonl> <stop-file> <interval-seconds: 1..10>
// コマンドの引数と環境変数は記録しない（分類にだけ使う）。
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import os from "node:os"

const [out, stop, intervalText] = process.argv.slice(2)
const interval = Number(intervalText)
if (!out || !stop || !Number.isInteger(interval) || interval < 1 || interval > 10) {
  process.stderr.write("usage: node sampler.mjs <samples.jsonl> <stop-file> <interval-seconds: 1..10>\n")
  process.exit(2)
}
const linux = process.platform === "linux"
let clkTck = 100
if (linux) {
  try { clkTck = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim()) || 100 } catch {}
}

const classify = (args) => {
  if (args.includes("ms-playwright/webkit")) return "webkit"
  // chromium-NNNN と chromium_headless_shell-NNNN の両方
  if (args.includes("ms-playwright/chromium")) return "chromium"
  if (/(^|[/\s])vite(\.js)?(\s|$)/.test(args) || args.includes("node_modules/vite/")) return "vite"
  if (args.includes("node_modules/playwright") || args.includes("node_modules/@playwright")) return "pwRunner"
  return null
}
const cpuTotals = () => os.cpus().reduce((s, c) => {
  for (const v of Object.values(c.times)) s.total += v
  s.idle += c.times.idle
  return s
}, { total: 0, idle: 0 })
const memAvailableMiB = () => {
  if (linux) {
    const m = readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+) kB/m)
    if (m) return Math.round(Number(m[1]) / 1024)
  }
  return Math.round(os.freemem() / 2 ** 20)
}
const procTicks = (pid) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    return Number(fields[11]) + Number(fields[12]) // utime + stime
  } catch { return null }
}

let prevCpu = cpuTotals()
let prevTicks = new Map()
let prevAt = Date.now()
const tick = () => {
  const now = Date.now()
  const dt = (now - prevAt) / 1000
  prevAt = now
  const cur = cpuTotals()
  const busy = cur.total > prevCpu.total ? Math.round(1000 * (1 - (cur.idle - prevCpu.idle) / (cur.total - prevCpu.total))) / 10 : null
  prevCpu = cur
  const groups = {}
  const ticks = new Map()
  let ps = ""
  try { ps = execFileSync("ps", ["-A", "-o", "pid=,rss=,pcpu=,args="], { encoding: "utf8", timeout: 3000 }) } catch {}
  for (const line of ps.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/)
    if (!m) continue
    const cls = classify(m[4])
    if (!cls) continue
    const pid = Number(m[1])
    let cpu = Number(m[3]) // macOS: 直近の平均。Linux では下の差分で置き換える
    if (linux) {
      const t = procTicks(pid)
      if (t !== null) ticks.set(pid, t)
      const p = prevTicks.get(pid)
      cpu = t !== null && p !== undefined && dt > 0 ? ((t - p) / clkTck / dt) * 100 : 0
    }
    const g = (groups[cls] ??= { n: 0, cpu: 0, rssMiB: 0 })
    g.n++
    g.cpu += cpu
    g.rssMiB += Number(m[2]) / 1024
  }
  prevTicks = ticks
  for (const g of Object.values(groups)) {
    g.cpu = Math.round(g.cpu * 10) / 10
    g.rssMiB = Math.round(g.rssMiB)
  }
  appendFileSync(out, JSON.stringify({ at: new Date(now).toISOString(), cpuBusyPercent: busy, load1: Math.round(os.loadavg()[0] * 100) / 100, memAvailableMiB: memAvailableMiB(), groups }) + "\n")
  if (existsSync(stop)) process.exit(0)
  setTimeout(tick, interval * 1000)
}
setTimeout(tick, interval * 1000)
