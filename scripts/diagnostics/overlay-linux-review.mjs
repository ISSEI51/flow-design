// Review only the three explicitly selected groups. Preserve raw failures.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const out = process.argv[3]
if (!out || !["write", "check"].includes(process.argv[2])) {
  throw new Error("usage: overlay-linux-review.mjs write|check <evidence-dir>")
}

if (process.argv[2] === "check") {
  const summary = JSON.parse(readFileSync(join(out, "summary.json"), "utf8"))
  if (!summary.ok) {
    console.error(summary.problems.join("\n"))
    process.exitCode = 1
  }
} else {
  const problems = []
  const groups = {}
  const expectedTitles = {
    fixed: ["Select inside a Dialog", "Select inside a Popover"],
    candidate: ["Select inside a Dialog", "Select inside a Popover"],
    "endpoint-controls": [
      "Dialog scale is near its endpoint before Select opens",
      "Popover scale reaches endpoint before Select opens",
    ],
  }
  const projects = ["desktop", "webkit"]
  const read = (path) => JSON.parse(readFileSync(path, "utf8"))
  const testsIn = (suites) => suites.flatMap((suite) => [
    ...(suite.specs ?? []).flatMap((spec) => (spec.tests ?? []).map((test) => ({ spec, test }))),
    ...testsIn(suite.suites ?? []),
  ])

  for (const [group, titles] of Object.entries(expectedTitles)) {
    const dir = join(out, group)
    const result = { exitCode: null, reportStats: null, cases: [] }
    groups[group] = result
    try {
      result.exitCode = Number(readFileSync(join(dir, "exit-code"), "utf8").trim())
      if (result.exitCode !== 0) problems.push(`${group}: raw exit ${result.exitCode}`)
      const report = read(join(dir, "report.json"))
      result.reportStats = report.stats
      const cases = testsIn(report.suites)
      if (cases.length !== 4) problems.push(`${group}: expected exactly 4 report cases, got ${cases.length}`)
      for (const project of projects) for (const title of titles) {
        const matches = cases.filter(({ spec, test }) => test.projectName === project && spec.title === title)
        if (matches.length !== 1) {
          problems.push(`${group}: expected exactly one ${project} ${title}, got ${matches.length}`)
          continue
        }
        const { test } = matches[0]
        const item = { project, title, expectedStatus: test.expectedStatus, timeout: test.timeout, statuses: test.results.map((r) => r.status) }
        result.cases.push(item)
        if (test.expectedStatus !== "passed" || test.timeout !== 30000 || test.results.length !== 1 || test.results[0].status !== "passed") {
          problems.push(`${group}: unexpected status, timeout, or retry for ${project} ${title}`)
        }
        const attachments = test.results[0].attachments ?? []
        const trace = attachments.find((a) => a.name === "trace" && a.path && existsSync(a.path))
        if (!trace) problems.push(`${group}: missing trace for ${project} ${title}`)
        if (group !== "fixed") {
          const attachment = attachments.find((a) => a.name === "overlay-opening-pause.json" && a.body)
          if (!attachment) {
            problems.push(`${group}: missing transition attachment for ${project} ${title}`)
            continue
          }
          try {
            const detail = JSON.parse(Buffer.from(attachment.body, "base64").toString("utf8"))
            const stopped = detail.observations.find((o) => o.requested)
            if (!stopped || stopped.readiness !== "resolved" || stopped.beforePause?.playState !== "running" ||
                !stopped.beforePause?.attached || stopped.atReady?.pending || stopped.atReady?.playState !== "paused" ||
                stopped.afterSeek?.pending || stopped.afterSeek?.playState !== "paused" || !stopped.afterSeek?.attached ||
                !(stopped.afterSeek?.progress > 0 && stopped.afterSeek?.progress < 1)) {
              problems.push(`${group}: transition identity/progress not proven for ${project} ${title}`)
            }
            if (group === "endpoint-controls" && title.startsWith("Dialog") &&
                (!detail.forceNearEndBeforePause || stopped.nearEnd?.playState !== "running" || !stopped.nearEnd?.attached)) {
              problems.push(`${group}: near-end Dialog control absent for ${project}`)
            }
            if (group === "endpoint-controls" && title.startsWith("Popover") &&
                (!detail.forceEndpointBeforeSeek || stopped.endpoint?.scale !== 1)) {
              problems.push(`${group}: endpoint Popover control absent for ${project}`)
            }
          } catch (error) {
            problems.push(`${group}: invalid transition attachment for ${project} ${title}: ${error.message}`)
          }
        }
      }
      if (report.stats?.unexpected !== 0 || report.stats?.skipped !== 0 || report.stats?.flaky !== 0 || report.stats?.expected !== 4) {
        problems.push(`${group}: report stats do not show exactly 4 passed`)
      }
    } catch (error) {
      problems.push(`${group}: missing or invalid raw evidence: ${error.message}`)
    }
  }

  let versions = null
  try {
    versions = read(join(out, "versions.json"))
    if (versions.os !== "linux" || versions.ubuntuVersion !== "24.04" || versions.node !== "v26.14.0" ||
        versions.playwright !== "1.65.1" || versions.vite !== "8.3.8" ||
        versions.browserVersions.chromium !== "159.0.8154.6" || versions.browserVersions.webkit !== "27.2") {
      problems.push("runtime versions differ from the fixed Linux control")
    }
  } catch (error) {
    problems.push(`missing or invalid runtime versions: ${error.message}`)
  }
  mkdirSync(out, { recursive: true })
  const summary = { ok: problems.length === 0, problems, versions, groups }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n")
  console.log(JSON.stringify({ ok: summary.ok, problems, groups: Object.fromEntries(Object.entries(groups).map(([name, value]) => [name, { exitCode: value.exitCode, reportStats: value.reportStats }])) }))
}
