#!/usr/bin/env node
// 一時的な診断（task_8e6d618e85b2、非出荷）。run.sh の証跡を集計し、summary.json と summary.md を書く。
// 使い方: node summarize.mjs <evidence-dir>
// 入力: identity.json、system.json、system.txt、versions.json、events.jsonl、samples.jsonl、runs/NN-条件/ の
//       exit-code、argv.txt、report.json、steps.jsonl（step-reporter.mjs）、list.log、test-results/（trace.zip）。
// 集計の値は、step の開始時刻と所要時間（test の開始からの ms）から計算する。trace がない条件（off、合格して捨てられた
// retain-on-failure）でも同じ方法で比べるためである。trace がある場合は、trace.zip の件数（操作、DOM のスナップショット、
// 画面のフレーム）も記録する。trace の呼び出しのログ（performing click action など）の解析は、ここでは行わない。
// 対照ごとの値（spec の行番号は候補 09aac784 のもの）:
//   C1 advanced.spec.ts の calendar のループ: count（80 行）、isVisible（82 行）、toHaveAccessibleName（83 行）
//   C2 overlays.spec.ts:1386: 1391 行の Fill の後の最初の Click（保存）、1394 行の Escape の後の最初の Click（閉じる）
//   C3 pages-data-management-screenshots.spec.ts:80: 108 行の Fill から、次の spec の行の step までの Click（地域、option）
//   C4 幅（Set viewport size）と移動（Navigate）の境界、操作の種類ごとの合計
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const out = process.argv[2]
if (!out) {
  process.stderr.write("usage: node summarize.mjs <evidence-dir>\n")
  process.exit(2)
}
const DEADLINE_MS = 30000
const lines = (f) => {
  if (!existsSync(f)) return []
  const r = []
  for (const l of readFileSync(f, "utf8").split("\n")) {
    if (!l.trim()) continue
    try { r.push(JSON.parse(l)) } catch { r.push({ type: "unparsable", text: l.slice(0, 200) }) }
  }
  return r
}
const json = (f) => {
  try { return JSON.parse(readFileSync(f, "utf8")) } catch { return null }
}
const text = (f) => (existsSync(f) ? readFileSync(f, "utf8") : null)
const quant = (a, p) => {
  const s = a.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y)
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null
}
const stats = (a) => ({ min: quant(a, 0), median: quant(a, 0.5), max: quant(a, 1), n: a.filter((x) => typeof x === "number").length })
const fmt = (s) => (s?.n ? `${s.min} / ${s.median} / ${s.max}` : "-")
const r0 = (x) => (typeof x === "number" ? Math.round(x) : x)

const traceInfo = (zip) => {
  try {
    const entries = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8", maxBuffer: 64 * 2 ** 20 }).trim().split("\n")
    const info = { bytes: statSync(zip).size, entries: entries.length, srcFiles: entries.filter((e) => e.startsWith("src/")).length, testTrace: entries.includes("test.trace"), actions: 0, frameSnapshots: 0, screencastFrames: 0 }
    for (const name of entries.filter((e) => /^\d+-trace\.trace$/.test(e))) {
      const body = execFileSync("unzip", ["-p", zip, name], { encoding: "utf8", maxBuffer: 1024 * 2 ** 20 })
      for (const l of body.split("\n")) {
        if (!l) continue
        const m = l.match(/^\{"type":"([a-z-]+)"/)
        const type = m ? m[1] : (() => { try { return JSON.parse(l).type } catch { return null } })()
        if (type === "before") info.actions++
        else if (type === "frame-snapshot") info.frameSnapshots++
        else if (type === "screencast-frame") info.screencastFrames++
      }
    }
    return info
  } catch (e) {
    return { error: String(e.message).split("\n")[0] }
  }
}

// step の種類（"Fill \"x\"" → Fill、expect は Expect）
const kind = (s) => (s.category === "expect" ? "Expect" : s.title.replace(/\s*".*$/s, ""))
const topLevel = (s) => (s.category === "pw:api" || s.category === "expect") && (s.parentCategory === null || s.parentCategory === "test.step")

const analyzeTest = (end, steps, control) => {
  const body = steps.filter(topLevel).sort((a, b) => a.startMs - b.startMs)
  const after = steps.find((s) => s.category === "hook" && s.title === "After Hooks" && s.depth === 0)
  const deadlineMs = end.status === "timedOut" && after ? after.startMs : null
  const limit = deadlineMs ?? Infinity
  const breakdown = {}
  for (const s of body) {
    if (s.startMs >= limit) continue
    const k = kind(s)
    const d = Math.min(s.durationMs, limit - s.startMs)
    const b = (breakdown[k] ??= { n: 0, ms: 0 })
    b.n++
    b.ms += d
  }
  for (const b of Object.values(breakdown)) b.ms = Math.round(b.ms)
  const before = steps.find((s) => s.category === "hook" && s.title === "Before Hooks" && s.depth === 0)
  const newPage = steps.find((s) => s.category === "pw:api" && s.title === "Create page")
  const markers = body.filter((s) => /^(Navigate|Set viewport size)/.test(s.title)).map((s) => ({ title: s.title, file: s.file, line: s.line, startMs: s.startMs, durationMs: s.durationMs }))
  const vps = body.filter((s) => s.title.startsWith("Set viewport size"))
  const endOfBody = deadlineMs ?? (after ? after.startMs : end.durationMs)
  const viewportSegments = vps.map((v, i) => ({ line: v.line, startMs: v.startMs, durationMs: (i + 1 < vps.length ? vps[i + 1].startMs : endOfBody) - v.startMs, complete: i + 1 < vps.length || deadlineMs === null }))
  const a = {
    beforeHooksMs: before?.durationMs ?? null,
    createPageMs: newPage?.durationMs ?? null,
    deadlineMs,
    remainingMs: end.status === "passed" ? DEADLINE_MS - end.durationMs : null,
    bodySteps: body.length,
    breakdown,
    markers,
    viewportSegments,
    lastBodyStep: (() => {
      const s = body.filter((x) => x.startMs < limit).at(-1)
      return s ? { title: s.title, file: s.file, line: s.line, startMs: s.startMs, durationMs: s.durationMs, error: s.error } : null
    })(),
  }
  if (control === "c1-calendar" && end.file === "advanced.spec.ts" && /calendar/.test(end.title)) {
    const loop = body.filter((s) => s.file === "advanced.spec.ts" && [80, 82, 83].includes(s.line) && s.startMs < limit)
    const at = (line) => loop.filter((s) => s.line === line)
    const goto = body.find((s) => s.file === "advanced.spec.ts" && s.line === 30)
    const heading = body.find((s) => s.file === "advanced.spec.ts" && s.line === 31)
    const finalCount = body.find((s) => s.file === "advanced.spec.ts" && s.line === 86)
    if (loop.length) {
      const span = Math.min(Math.max(...loop.map((s) => s.startMs + s.durationMs)), limit) - loop[0].startMs
      const inside = loop.reduce((t, s) => t + Math.min(s.durationMs, limit - s.startMs), 0)
      const visible = at(82).length
      a.calendar = {
        gotoMs: goto?.durationMs ?? null,
        headingWaitMs: heading?.durationMs ?? null,
        loopStartMs: loop[0].startMs,
        countCalls: at(80).length,
        isVisibleCalls: visible,
        nameChecks: at(83).length,
        nameFailures: at(83).filter((s) => s.error).length,
        loopCompleted: !!finalCount,
        loopSpanMs: Math.round(span),
        insideMs: Math.round(inside),
        betweenMs: Math.round(span - inside),
        perElementMs: visible ? Math.round((span / visible) * 10) / 10 : null,
      }
    }
  }
  if (control?.startsWith("c2-") && end.file === "overlays.spec.ts") {
    const fill = body.find((s) => s.file === "overlays.spec.ts" && s.line === 1391)
    const esc = body.find((s) => s.file === "overlays.spec.ts" && s.line === 1394)
    const busy = body.find((s) => s.file === "overlays.spec.ts" && s.line === 1393)
    const save = fill ? body.find((s) => s.startMs > fill.startMs && s.title === "Click") : null
    const close = esc ? body.find((s) => s.startMs > esc.startMs && s.title === "Click") : null
    const guard = esc && close ? body.filter((s) => s.file === "pointer-guard.ts" && s.title !== "Click" && s.startMs >= esc.startMs + esc.durationMs && s.startMs < close.startMs) : []
    a.saveWindow = {
      saveClickStartMs: save?.startMs ?? null,
      saveClickEndMs: save ? save.startMs + save.durationMs : null,
      busyCheckEndMs: busy ? busy.startMs + busy.durationMs : null,
      escapeStartMs: esc?.startMs ?? null,
      closeClickStartMs: close?.startMs ?? null,
      closeClickDurationMs: close?.durationMs ?? null,
      closeClickError: close?.error ?? null,
      saveStartToCloseStartMs: save && close ? close.startMs - save.startMs : null,
      saveEndToCloseStartMs: save && close ? close.startMs - (save.startMs + save.durationMs) : null,
      pointerGuardStepsBeforeClose: guard.length,
      pointerGuardMsBeforeClose: guard.reduce((t, s) => t + s.durationMs, 0),
    }
  }
  if (control === "c3-data-management" && end.file === "pages-data-management-screenshots.spec.ts") {
    const spec = "pages-data-management-screenshots.spec.ts"
    const anchor = body.find((s) => s.file === spec && s.line === 108)
    if (anchor) {
      const next = body.find((s) => s.file === spec && s.line > 108 && s.startMs > anchor.startMs)
      const clicks = body.filter((s) => s.title === "Click" && s.startMs > anchor.startMs && (!next || s.startMs < next.startMs))
      a.regionSelect = {
        anchorEndMs: anchor.startMs + anchor.durationMs,
        clicks: clicks.map((s) => ({ startMs: s.startMs, durationMs: s.durationMs, error: s.error })),
        nextSpecStep: next ? { title: next.title, line: next.line, startMs: next.startMs } : null,
      }
    }
  }
  return a
}

const identity = json(join(out, "identity.json"))
const system = json(join(out, "system.json"))
const systemTxt = text(join(out, "system.txt")) ?? ""
const versions = json(join(out, "versions.json"))
const events = lines(join(out, "events.jsonl"))
const samples = lines(join(out, "samples.jsonl"))
const plan = events.find((e) => e.phase === "plan")
const control = plan?.control ?? identity?.control ?? null
const pick = (re) => systemTxt.match(re)?.[1]?.trim() ?? null
const machine = {
  cpuModel: pick(/^Model name:\s*(.+)$/m) ?? pick(/^model name\s*:\s*(.+)$/m) ?? system?.cpuModels?.join(", ") ?? null,
  vcpu: system?.cpus ?? null,
  memMiB: system?.totalMemMiB ?? null,
  dmiVendor: pick(/^dmi\.sys_vendor (.+)$/m),
  dmiProduct: pick(/^dmi\.product_name (.+)$/m),
  virt: pick(/^virt (.+)$/m),
  kernel: system?.release ?? null,
  image: (() => {
    const m = systemTxt.match(/^ImageOS (\S*) ImageVersion (\S*)/m)
    return m && (m[1] || m[2]) ? `${m[1]} ${m[2]}` : null
  })(),
}

const runs = []
for (const start of events.filter((e) => e.phase === "start")) {
  const end = events.find((e) => e.phase === "end" && e.run === start.run)
  const dir = join(out, "runs", start.run)
  const report = json(join(dir, "report.json"))
  const stepLines = lines(join(dir, "steps.jsonl"))
  const log = text(join(dir, "list.log")) ?? ""
  const exitText = text(join(dir, "exit-code"))
  const t0 = Date.parse(start.time)
  const t1 = end ? Date.parse(end.time) : null
  const inRun = samples.filter((s) => {
    const t = Date.parse(s.at)
    return t >= t0 && (t1 === null || t <= t1)
  })
  const g = (cls, key) => inRun.map((s) => s.groups?.[cls]?.[key] ?? 0)
  const tests = []
  for (const e of stepLines.filter((x) => x.type === "test-end")) {
    const steps = stepLines.filter((x) => x.type === "step" && x.testId === e.testId && x.repeatEachIndex === e.repeatEachIndex)
    const tr = e.attachments.find((x) => x.name === "trace" && x.path && existsSync(x.path))
    tests.push({
      project: e.project,
      file: e.file,
      line: e.line,
      title: e.title,
      repeatEachIndex: e.repeatEachIndex,
      parallelIndex: e.parallelIndex,
      workerIndex: e.workerIndex,
      startTime: e.startTime,
      status: e.status,
      durationMs: r0(e.durationMs),
      errors: e.errors,
      trace: tr ? { path: relative(out, tr.path), ...traceInfo(tr.path) } : null,
      analysis: analyzeTest(e, steps, control),
    })
  }
  const reportResults = []
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) for (const t of spec.tests) for (const r of t.results) reportResults.push({ project: t.projectName, status: r.status, duration: r.duration })
    for (const s of suite.suites ?? []) walk(s)
  }
  for (const s of report?.suites ?? []) walk(s)
  const count = (st) => tests.filter((t) => t.status === st).length
  const problems = []
  if (!report) problems.push("report.json がない")
  if (exitText === null) problems.push("exit-code がない")
  if (report && reportResults.length !== tests.length) problems.push(`report.json の結果 ${reportResults.length} 件と steps.jsonl の test-end ${tests.length} 件が違う`)
  if (report && report.config?.metadata?.diag?.condition !== start.cond) problems.push(`report.json の metadata の条件（${report.config?.metadata?.diag?.condition}）が実行（${start.cond}）と違う`)
  const tracedAll = start.trace === "on-full" || start.trace === "on-nosnap"
  if (tracedAll && tests.some((t) => !t.trace)) problems.push("trace mode on なのに trace がない test がある")
  if (start.trace === "cli-off" && tests.some((t) => t.trace)) problems.push("trace off なのに trace がある test がある")
  if (start.trace === "on-nosnap" && tests.some((t) => t.trace?.frameSnapshots || t.trace?.screencastFrames)) problems.push("on-nosnap なのに DOM のスナップショットか画面のフレームがある")
  if (start.trace === "rof-noscreencast" && tests.some((t) => t.trace?.screencastFrames)) problems.push("rof-noscreencast なのに画面のフレームがある")
  runs.push({
    run: start.run,
    order: start.order,
    cond: start.cond,
    trace: start.trace,
    workers: start.workers,
    repeat: start.repeat,
    projects: start.projects,
    target: start.target,
    grep: start.grep,
    warmup: start.cond === "warmup",
    start: start.time,
    wallS: t1 ? Math.round((t1 - t0) / 10) / 100 : null,
    exit: end?.exit ?? (exitText === null ? null : Number(exitText.trim())),
    listeningBefore: start.listeningBefore,
    listeningAfter: end?.listeningAfter ?? null,
    leftoverListenerTerminated: events.some((e) => e.phase === "leftover-listener-terminated" && e.run === start.run),
    report: report ? {
      playwrightVersion: report.config?.version ?? null,
      workers: report.config?.workers ?? null,
      metadataDiag: report.config?.metadata?.diag ?? null,
      projects: (report.config?.projects ?? []).map((p) => ({ name: p.name, timeout: p.timeout, retries: p.retries, repeatEach: p.repeatEach })),
      stats: report.stats ?? null,
      errors: (report.errors ?? []).map((e) => String(e.message ?? "").split("\n")[0]),
    } : null,
    counts: { passed: count("passed"), failed: count("failed"), timedOut: count("timedOut"), skipped: count("skipped"), interrupted: count("interrupted") },
    vite: {
      depsOptimized: (log.match(/new dependencies optimized/gi) ?? []).length,
      depsChangedReload: (log.match(/optimized dependencies changed/gi) ?? []).length,
      pageReload: (log.match(/page reload/gi) ?? []).length,
      hmrUpdate: (log.match(/hmr update/gi) ?? []).length,
    },
    pointerGuardLines: (log.match(/POINTER-GUARD/g) ?? []).length,
    problems,
    resources: {
      samples: inRun.length,
      cpuBusyPercent: stats(inRun.map((s) => s.cpuBusyPercent)),
      load1: stats(inRun.map((s) => s.load1)),
      memAvailableMiB: stats(inRun.map((s) => s.memAvailableMiB)),
      webkit: { procs: stats(g("webkit", "n")), cpuPercent: stats(g("webkit", "cpu")), rssMiB: stats(g("webkit", "rssMiB")) },
      chromium: { procs: stats(g("chromium", "n")), cpuPercent: stats(g("chromium", "cpu")), rssMiB: stats(g("chromium", "rssMiB")) },
      vite: { cpuPercent: stats(g("vite", "cpu")), rssMiB: stats(g("vite", "rssMiB")) },
      pwRunner: { cpuPercent: stats(g("pwRunner", "cpu")), rssMiB: stats(g("pwRunner", "rssMiB")) },
    },
    tests,
  })
}

const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), control, identity, machine, system, versions, plan, runs }
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n")

const md = []
md.push(`# 期限超過 8 件の限定対照 ${control ?? "?"}（一時的な診断、09aac784 の直接の子）`, "")
md.push("正式な Quality ではない。期限 30 s、retries 0。00-warmup は集計の対象外。3 worker の条件は同じ対象の同時 3 反復で、正式 lane と同じ負荷ではない。", "")
if (identity) md.push(`- 版: head ${identity.head}、tree ${identity.tree}、親 ${identity.parent}（候補と一致: ${identity.parentIsCandidate}）、preview の tree が候補と一致: ${identity.previewTreeIsCandidate}`)
md.push(`- 実行機: ${machine.cpuModel ?? "?"}、vCPU ${machine.vcpu ?? "?"}、メモリ ${machine.memMiB ?? "?"} MiB、DMI ${machine.dmiVendor ?? "-"} / ${machine.dmiProduct ?? "-"}、仮想化 ${machine.virt ?? "-"}、kernel ${machine.kernel ?? "?"}、イメージ ${machine.image ?? "-"}`)
if (versions) md.push(`- 実測の版: Node ${versions.node}、@playwright/test ${versions.packages?.["@playwright/test"]}、Vite ${versions.packages?.vite}、${Object.entries(versions.browsers ?? {}).map(([k, v]) => `${k} ${v.version}`).join("、")}`)
md.push("", "## 実行", "", "| 順 | 実行 | trace | workers × 反復 | projects | 秒 | 生の exit | passed / failed / timedOut | 機械の CPU（%）最小 / 中央 / 最大 | load1 中央 / 最大 | MemAvailable 最小（MiB） | WebKit / Chromium の CPU 中央（%） | Vite の再最適化 / 再読み込み | 不足 |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const r of runs) {
  const x = r.resources
  md.push(`| ${r.order} | ${r.run} | ${r.trace} | ${r.workers} × ${r.repeat} | ${r.projects} | ${r.wallS} | ${r.exit} | ${r.counts.passed} / ${r.counts.failed} / ${r.counts.timedOut} | ${fmt(x.cpuBusyPercent)} | ${x.load1.median} / ${x.load1.max} | ${x.memAvailableMiB.min} | ${x.webkit.procs.max ? x.webkit.cpuPercent.median : "-"} / ${x.chromium.procs.max ? x.chromium.cpuPercent.median : "-"} | ${r.vite.depsOptimized + r.vite.depsChangedReload} / ${r.vite.pageReload} | ${r.problems.length ? r.problems.join("; ") : "-"} |`)
}
const kinds = ["Navigate", "Click", "Screenshot", "Expect", "Evaluate", "Mouse move"]
md.push("", "## test ごと（ms。操作の種類の合計は期限まで）", "", `| 実行 | project | 反復 | parallelIndex | 状態 | 所要 | 30 s までの残り | 期限の時点 | Before Hooks / newPage | ${kinds.join(" | ")} | trace（bytes、操作、DOM、画面） |`, `| --- | --- | --- | --- | --- | --- | --- | --- | --- | ${kinds.map(() => "---").join(" | ")} | --- |`)
for (const r of runs) {
  if (r.warmup) continue
  for (const t of r.tests) {
    const a = t.analysis
    const tr = t.trace
    const k = kinds.map((n) => (a.breakdown[n] ? `${a.breakdown[n].ms}（${a.breakdown[n].n}）` : "-"))
    const at = a.deadlineMs !== null && a.lastBodyStep ? `${a.lastBodyStep.title}（${a.lastBodyStep.file}:${a.lastBodyStep.line}）` : "-"
    md.push(`| ${r.run} | ${t.project} | ${t.repeatEachIndex} | ${t.parallelIndex} | ${t.status} | ${t.durationMs} | ${a.remainingMs ?? "-"} | ${at} | ${a.beforeHooksMs ?? "-"} / ${a.createPageMs ?? "-"} | ${k.join(" | ")} | ${tr ? (tr.error ? tr.error : `${tr.bytes}、${tr.actions}、${tr.frameSnapshots}、${tr.screencastFrames}`) : "-"} |`)
  }
}
const all = runs.filter((r) => !r.warmup).flatMap((r) => r.tests.map((t) => ({ r, t })))
if (all.some(({ t }) => t.analysis.calendar)) {
  md.push("", "## C1: calendar のループ（ms）", "", "| 実行 | project | 状態 | 所要 | goto | 見出し | 確かめた要素（isVisible） | 名前の確認 / 失敗 | ループ完了 | ループ | 呼び出しの中 | 間 | 1 要素あたり |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
  for (const { r, t } of all) {
    const c = t.analysis.calendar
    if (!c) continue
    md.push(`| ${r.run} | ${t.project} | ${t.status} | ${t.durationMs} | ${c.gotoMs} | ${c.headingWaitMs} | ${c.isVisibleCalls} | ${c.nameChecks} / ${c.nameFailures} | ${c.loopCompleted} | ${c.loopSpanMs} | ${c.insideMs} | ${c.betweenMs} | ${c.perElementMs} |`)
  }
}
if (all.some(({ t }) => t.analysis.saveWindow)) {
  md.push("", "## C2: 保存の押下から閉じるボタンの押下まで（ms、test の開始から。製品の保存は 800 ms）", "", "| 実行 | project | 反復 | 状態 | 保存の Click 開始 / 終了 | aria-busy の確認の終了 | Escape | 閉じる Click の開始 | 保存の開始→閉じるの開始 | 保存の終了→閉じるの開始 | その間の pointer-guard（件、ms） | 閉じる Click の時間 / エラー |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
  for (const { r, t } of all) {
    const s = t.analysis.saveWindow
    if (!s) continue
    md.push(`| ${r.run} | ${t.project} | ${t.repeatEachIndex} | ${t.status} | ${s.saveClickStartMs} / ${s.saveClickEndMs} | ${s.busyCheckEndMs} | ${s.escapeStartMs} | ${s.closeClickStartMs} | ${s.saveStartToCloseStartMs} | ${s.saveEndToCloseStartMs} | ${s.pointerGuardStepsBeforeClose}、${s.pointerGuardMsBeforeClose} | ${s.closeClickDurationMs} / ${s.closeClickError ?? "-"} |`)
  }
}
if (all.some(({ t }) => t.analysis.regionSelect)) {
  md.push("", "## C3: 地域の Select（108 行の Fill の後の Click）", "", "| 実行 | 反復 | parallelIndex | 状態 | 所要 | Click（開始 ms、時間 ms、エラー） | 次の spec の行の step |", "| --- | --- | --- | --- | --- | --- | --- |")
  for (const { r, t } of all) {
    const s = t.analysis.regionSelect
    if (!s) continue
    md.push(`| ${r.run} | ${t.repeatEachIndex} | ${t.parallelIndex} | ${t.status} | ${t.durationMs} | ${s.clicks.map((c) => `${c.startMs}、${c.durationMs}${c.error ? `、${c.error}` : ""}`).join(" / ")} | ${s.nextSpecStep ? `${s.nextSpecStep.title}（${s.nextSpecStep.line} 行、${s.nextSpecStep.startMs}）` : "なし"} |`)
  }
}
if (control === "c4-cumulative") {
  md.push("", "## C4: 幅の区間と移動（ms。* は期限で打ち切り）", "", "| 実行 | project | 反復 | 状態 | 所要 | 幅の区間 | Navigate の開始（行） |", "| --- | --- | --- | --- | --- | --- | --- |")
  for (const { r, t } of all) {
    const a = t.analysis
    const seg = a.viewportSegments.map((v) => `${v.durationMs}${v.complete ? "" : "*"}`).join(" / ") || "-"
    const nav = a.markers.filter((m) => m.title.startsWith("Navigate")).map((m) => `${m.startMs}（${m.line}）`).join(" ")
    md.push(`| ${r.run} | ${t.project} | ${t.repeatEachIndex} | ${t.status} | ${t.durationMs} | ${seg} | ${nav || "-"} |`)
  }
}
const problems = runs.flatMap((r) => r.problems.map((p) => `- ${r.run}: ${p}`))
md.push("", "## 証跡の不足", "", ...(problems.length ? problems : ["- なし"]))
writeFileSync(join(out, "summary.md"), md.join("\n") + "\n")
process.stdout.write(md.join("\n") + "\n")
