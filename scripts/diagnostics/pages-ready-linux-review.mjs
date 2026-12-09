#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const mode = process.argv[2]
const root = process.argv[3]
if (!['write', 'check'].includes(mode) || !root) {
  console.error('usage: pages-ready-linux-review.mjs write|check <evidence-dir>')
  process.exit(2)
}

const cases = {
  'entry-restriction': "the entry of the page shows a restriction as a warning; unverified permissions hide the selected owner's name",
  'overview-163': 'A → B → A: delayed responses from earlier visits never replace the latest values',
}
const problems = []
const read = (path) => existsSync(path) ? readFileSync(path, 'utf8') : null
const parse = (path) => {
  const body = read(path)
  if (body === null) return null
  try { return JSON.parse(body) } catch { problems.push(`invalid JSON: ${path}`); return null }
}
const files = (path) => {
  if (!existsSync(path)) return []
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name)
    return entry.isDirectory() ? files(child) : [child]
  })
}
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const specs = (suites) => suites.flatMap((suite) => [...(suite.specs ?? []), ...specs(suite.suites ?? [])])

const versions = parse(join(root, 'versions.json'))
if (!versions) problems.push('missing versions.json')
else if (versions.ubuntuVersion !== '24.04' || versions.node !== 'v26.14.0' ||
  versions.playwright !== '1.65.1' || versions.webkit !== '27.2') problems.push('unexpected runtime version')

const results = {}
for (const [name, expectedTitle] of Object.entries(cases)) {
  const dir = join(root, name)
  const selected = read(join(dir, 'selection.txt'))
  const log = read(join(dir, 'raw.log'))
  const rawExit = read(join(dir, 'exit-code'))?.trim()
  const report = parse(join(dir, 'report.json'))
  if (!selected?.includes('Total: 1 test in 1 file') || !selected.includes(expectedTitle)) problems.push(`${name}: invalid selection`)
  if (log === null) problems.push(`${name}: missing raw log`)
  if (!/^[0-9]+$/.test(rawExit ?? '')) problems.push(`${name}: missing raw exit`)
  const matching = report ? specs(report.suites ?? []).filter((spec) => spec.title === expectedTitle) : []
  if (matching.length !== 1 || specs(report?.suites ?? []).length !== 1) problems.push(`${name}: report is not exactly one selected test`)
  const test = matching[0]?.tests?.[0]
  const run = test?.results?.[0]
  if (matching[0]?.tests?.length !== 1 || test?.results?.length !== 1 || test?.projectName !== 'webkit' ||
    test?.timeout !== 30000 || test?.expectedStatus !== 'passed' || run?.retry !== 0) problems.push(`${name}: changed test contract or duplicate result`)
  const traces = files(join(dir, 'test-results')).filter((path) => path.endsWith('/trace.zip'))
  if (traces.length !== 1) problems.push(`${name}: expected one trace, got ${traces.length}`)
  const diagnostics = files(join(dir, 'test-results')).filter((path) => path.endsWith('/analytics-ready-failure.json'))
  if (diagnostics.length > 1 || (name === 'entry-restriction' && diagnostics.length > 0)) problems.push(`${name}: unexpected diagnostic file count`)
  const diagnostic = diagnostics.length === 1 ? parse(diagnostics[0]) : null
  if (diagnostic && diagnostic.caseKey !== 'overview-163') problems.push(`${name}: wrong diagnostic case key`)
  results[name] = {
    exitCode: rawExit === undefined ? null : Number(rawExit),
    status: test?.status ?? null,
    resultStatus: run?.status ?? null,
    startTime: run?.startTime ?? null,
    durationMs: run?.duration ?? null,
    errorLocation: run?.errorLocation ?? null,
    trace: traces[0] ? { path: traces[0].slice(root.length + 1), sha256: hash(traces[0]) } : null,
    readyDiagnostic: diagnostics[0] ? { path: diagnostics[0].slice(root.length + 1), sha256: hash(diagnostics[0]),
      firstObservationMs: diagnostic?.firstObservationMs ?? null,
      summaryReadyObservedMs: diagnostic?.summaryReadyObservedMs ?? null } : null,
  }
}
const summary = { fixedHead: read(join(root, 'fixed-head'))?.trim() ?? null,
  diagnosticHead: read(join(root, 'diagnostic-head'))?.trim() ?? null,
  specBlob: read(join(root, 'spec-blob'))?.trim() ?? null,
  versions, results, problems }
if (summary.fixedHead !== 'f31518da7c7a094805f7007b921cfb7fefa121fe' ||
  summary.specBlob !== '9be8b0f1a94f86a612786acde1ac7b2389eaca9c' || !summary.diagnosticHead) problems.push('missing fixed source identity')
if (mode === 'write') {
  writeFileSync(join(root, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
  console.log(JSON.stringify(summary))
} else {
  if (problems.length || Object.values(results).some((result) => result.exitCode !== 0 || result.status !== 'expected' || result.resultStatus !== 'passed')) {
    console.error(JSON.stringify(summary))
    process.exit(1)
  }
  console.log(JSON.stringify(summary))
}
