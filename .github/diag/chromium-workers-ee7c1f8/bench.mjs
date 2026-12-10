#!/usr/bin/env node
// 一時的な診断（非出荷）。host の CPU の速さの目安を測る。同じ Node、同じ処理（整数の演算、小さな割り当て、JSON の往復）を、
// 1 並列（main thread で 3 回）と、2、3、4 並列（worker_threads。各 1 回）で実行し、所要（ms）を記録する。
// test の実行の前と後に 1 回ずつ呼ぶ。外部への通信、環境変数の記録はしない。
//
// 使い方: node bench.mjs <output-jsonl> <label>
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads"
import { appendFileSync } from "node:fs"
import { performance } from "node:perf_hooks"

const N = 400_000_000

function work(n) {
  let h = 0x811c9dc5
  let keep = []
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (i & 0xff), 16777619) >>> 0
    if ((i & 4095) === 0) {
      keep.push({ i, s: h.toString(36), a: [h & 7, h & 15] })
      if (keep.length > 512) keep = JSON.parse(JSON.stringify(keep)).slice(256)
    }
  }
  return (h ^ keep.length) >>> 0
}

function timed(n) {
  const start = performance.now()
  const value = work(n)
  return { ms: Math.round(performance.now() - start), value }
}

if (!isMainThread) {
  parentPort.postMessage(timed(workerData.n))
} else {
  const [out, label] = process.argv.slice(2)
  if (!out || !label) {
    process.stderr.write("usage: node bench.mjs <output-jsonl> <label>\n")
    process.exit(2)
  }
  const single = [timed(N), timed(N), timed(N)].map((r) => r.ms)
  const parallel = {}
  for (const k of [2, 3, 4]) {
    const start = performance.now()
    const results = await Promise.all(Array.from({ length: k }, () => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { n: N } })
      worker.once("message", resolve)
      worker.once("error", reject)
    })))
    parallel[k] = { wallMs: Math.round(performance.now() - start), workerMs: results.map((r) => r.ms) }
  }
  const record = { label, at: new Date().toISOString(), n: N, node: process.version, singleMs: single, parallel }
  appendFileSync(out, JSON.stringify(record) + "\n")
  process.stdout.write(`BENCH ${JSON.stringify(record)}\n`)
}
