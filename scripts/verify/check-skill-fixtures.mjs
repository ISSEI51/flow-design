#!/usr/bin/env node
// Static input check for the Agent Skills examples. This does not execute a
// client, start a browser, or replace the isolated React host build.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path"
import { Script } from "node:vm"

const root = resolve(process.argv[2] ?? "docs/agent-skills/fixtures")
if (process.argv.length > 3) {
  console.error("usage: node scripts/verify/check-skill-fixtures.mjs [fixtures-root]")
  process.exit(2)
}
const billingExists = existsSync(resolve(root, "billing"))
const cases = ["bad-ui", "brand-extension", "button",
  "csv-import", "customers", "dashboard", "review-only"]
if (billingExists) cases.push("billing")
const required = ["README.md", "style.css", "dashboard/data.json",
  "csv-import/sample-valid.csv", "csv-import/sample-invalid.csv"]
if (billingExists) required.push("billing/copy.js", "billing/mock-api.js")
const problems = []
const counts = { html: 0, scripts: 0, json: 0, csv: 0 }

function file(path) {
  const full = resolve(root, path)
  const rel = relative(root, full)
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    problems.push(`reference leaves fixture root: ${path}`)
    return null
  }
  try {
    if (!statSync(full).isFile()) throw Error("not a file")
    return readFileSync(full, "utf8")
  } catch (error) {
    problems.push(`missing or unreadable ${path}: ${error.message}`)
    return null
  }
}

function checkScript(source, label) {
  try {
    new Script(source, { filename: label })
    counts.scripts++
  } catch (error) {
    problems.push(`invalid JavaScript ${label}: ${error.message}`)
  }
}

function checkJson(source, label) {
  try {
    JSON.parse(source)
    counts.json++
  } catch (error) {
    problems.push(`invalid JSON ${label}: ${error.message}`)
  }
}

function localReference(from, target) {
  if (!target || target.startsWith("/") || target.startsWith("#") ||
      target.startsWith("?") || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
    problems.push(`non-local fixture reference ${from}: ${target}`)
    return
  }
  file(relative(root, resolve(root, dirname(from), target)))
}

for (const path of required) {
  const source = file(path)
  if (source !== null && !source.trim()) problems.push(`empty input: ${path}`)
}

for (const name of cases) {
  const path = `${name}/index.html`
  const html = file(path)
  if (html === null) continue
  counts.html++
  if (!/^\s*<!doctype html>/i.test(html) || !/<html\b/i.test(html) || !/<\/html\s*>/i.test(html)) {
    problems.push(`incomplete HTML document: ${path}`)
  }
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  if (scripts.length !== [...html.matchAll(/<script\b/gi)].length) {
    problems.push(`unterminated script element: ${path}`)
  }
  if (!scripts.length && name === "billing") problems.push(`missing script elements: ${path}`)
  if (name === "billing") {
    const sources = scripts.map(([, attrs]) => attrs.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2]).filter(Boolean)
    if (sources.indexOf("copy.js") < 0 || sources.indexOf("mock-api.js") < 0 ||
        sources.indexOf("copy.js") > sources.indexOf("mock-api.js")) {
      problems.push(`billing scripts must load copy.js before mock-api.js: ${path}`)
    }
  }
  for (const [, attrs, body] of scripts) {
    const src = attrs.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2]
    if (src) {
      localReference(path, src)
      if (body.trim()) problems.push(`external script has inline body: ${path}`)
    } else if (body.trim()) {
      checkScript(body, `${path} inline script`)
      for (const [, jsonPath] of body.matchAll(/["']([^"'\s]+\.json)["']/g)) {
        localReference(path, jsonPath)
      }
    } else {
      problems.push(`empty script element: ${path}`)
    }
  }
  for (const [, attrs] of html.matchAll(/<link\b([^>]*)>/gi)) {
    if (!/\brel\s*=\s*(["'])stylesheet\1/i.test(attrs)) continue
    const href = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2]
    localReference(path, href)
  }
}

function walk(dir = "") {
  let entries
  try { entries = readdirSync(resolve(root, dir), { withFileTypes: true }) }
  catch (error) {
    problems.push(`missing fixture directory ${dir || "."}: ${error.message}`)
    return
  }
  for (const entry of entries) {
    const path = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      walk(path)
    } else if (entry.isFile()) {
      const ext = extname(path)
      if (ext === ".js" && !path.startsWith("react-host/")) {
        const source = file(path)
        if (source !== null) checkScript(source, path)
      } else if (ext === ".json") {
        const source = file(path)
        if (source !== null) checkJson(source, path)
      } else if (ext === ".csv") {
        const source = file(path)
        if (source !== null) {
          if (!source.trim()) problems.push(`empty CSV input: ${path}`)
          else counts.csv++
        }
      }
    } else {
      problems.push(`unsupported fixture entry: ${path}`)
    }
  }
}
walk()

if (problems.length) {
  for (const problem of problems) console.error(problem)
  process.exit(1)
}
console.log(JSON.stringify({ root, ...counts, verdict: "pass" }))
