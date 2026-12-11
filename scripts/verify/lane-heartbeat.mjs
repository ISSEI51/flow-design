#!/usr/bin/env node
// Bounded resource and progress sampling for one GitHub-hosted browser lane.
// Do not capture command arguments or environment variables: either may contain secrets.
import { appendFileSync, closeSync, openSync, readSync, statSync } from "node:fs"
import { cpus, freemem, totalmem } from "node:os"
import { execFileSync } from "node:child_process"
import { join } from "node:path"

const [out, intervalText] = process.argv.slice(2)
const interval = Number(intervalText)
if (!out || !Number.isInteger(interval) || interval < 10 || interval > 300) {
  process.stderr.write("usage: node lane-heartbeat.mjs <evidence-dir> <interval-seconds: 10..300>\n")
  process.exit(2)
}

const raw = join(out, "raw.log")
const target = join(out, "heartbeat.jsonl")
let previousCpu = null
let lastOutputAt = null
let offset = 0
let stopped = false

function safe(command, args) {
  try { return execFileSync(command, args, { encoding: "utf8", timeout: 3000 }) }
  catch { return null }
}

function cpuBusyPercent() {
  const totals = cpus().reduce((sum, cpu) => {
    for (const value of Object.values(cpu.times)) sum.total += value
    sum.idle += cpu.times.idle
    return sum
  }, { total: 0, idle: 0 })
  const result = previousCpu && totals.total > previousCpu.total
    ? Math.round(1000 * (1 - (totals.idle - previousCpu.idle) / (totals.total - previousCpu.total))) / 10
    : null
  previousCpu = totals
  return result
}

function disk() {
  const output = safe("df", ["-Pk", out])
  const line = output?.trim().split("\n").at(-1)?.trim().split(/\s+/)
  if (!line || line.length < 5) return null
  return { totalKiB: Number(line[1]), usedKiB: Number(line[2]), availableKiB: Number(line[3]) }
}

function processes() {
  const output = safe("ps", ["-eo", "pid=,ppid=,comm=,%cpu=,rss="])
  if (!output) return null
  const rows = output.trim().split("\n")
  const relevant = rows.flatMap((row) => {
    const match = row.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)$/)
    if (!match) return []
    const [, pid, ppid, command, cpu, rss] = match
    if (!/node|vite|playwright|chrom|webkit|WebKit|firefox/i.test(command)) return []
    return [{ pid: Number(pid), ppid: Number(ppid), command, cpuPercent: Number(cpu), rssKiB: Number(rss) }]
  })
  return { total: rows.length, matching: relevant.length, top: relevant.sort((a, b) => b.rssKiB - a.rssKiB).slice(0, 12) }
}

function logProgress() {
  try {
    const size = statSync(raw).size
    if (size < offset) offset = 0
    if (size > offset) {
      const length = Math.min(size - offset, 1024 * 1024)
      const buffer = Buffer.alloc(length)
      const fd = openSync(raw, "r")
      try { readSync(fd, buffer, 0, length, size - length) }
      finally { closeSync(fd) }
      const lines = buffer.toString("utf8").split("\n")
      if (lines.some((line) => line.trim() && !line.includes("HEARTBEAT "))) {
        lastOutputAt = new Date().toISOString()
      }
      offset = size
    }
    return { bytes: size, lastNonHeartbeatOutputAt: lastOutputAt }
  } catch {
    return { bytes: null, lastNonHeartbeatOutputAt: lastOutputAt }
  }
}

async function sample() {
  const progress = logProgress()
  const record = {
    at: new Date().toISOString(),
    cpuBusyPercent: cpuBusyPercent(),
    memory: { totalBytes: totalmem(), freeBytes: freemem() },
    disk: disk(),
    processes: processes(),
    progress,
  }
  appendFileSync(target, JSON.stringify(record) + "\n")
  process.stdout.write(`HEARTBEAT ${record.at} outputBytes=${progress.bytes ?? "unknown"} lastOutput=${progress.lastNonHeartbeatOutputAt ?? "none"} cpuBusyPercent=${record.cpuBusyPercent ?? "unknown"}\n`)
}

process.on("SIGTERM", () => { stopped = true; process.exit(0) })
process.on("SIGINT", () => { stopped = true; process.exit(0) })
await sample()
while (!stopped) {
  await new Promise((resolve) => setTimeout(resolve, interval * 1000))
  if (!stopped) await sample()
}
