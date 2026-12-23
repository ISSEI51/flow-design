#!/usr/bin/env node
/**
 * Remove the apt sources that a browser install does not need, before `npx playwright install --with-deps`.
 *
 * Playwright installs its system packages from the Ubuntu archive only. The GitHub ubuntu-24.04 runner image also lists
 * packages.microsoft.com. `apt-get update` exits with code 100 when any listed source fails, so an HTTP 403 from that
 * source failed the browser install of the lane pages-chromium-1 (run 48795095397, 2026-12-11) and of the job
 * registry-install (run 49198518588 attempt 1, 2026-12-14), although no package came from it.
 *
 * Command: node scripts/verify/apt-sources.mjs prune [root]
 * - Reads <root>/etc/apt/sources.list and every *.list and *.sources file of <root>/etc/apt/sources.list.d.
 * - A file in sources.list.d whose every URI is an Ubuntu archive URI (isUbuntuUri) is kept. A file with any other URI
 *   is moved to <root>/etc/apt/sources.list.d.unused (with sudo when root is the system root / and the process is not
 *   root). Files without a URI are kept. /etc/apt/sources.list itself is never changed.
 * - deb822 (.sources) stanzas that apt disables are not read by apt; their URIs are not counted. apt disables a stanza
 *   whose Enabled value is false to its StringToBool: no, false, without, off or disable in any case, or an integer 0
 *   (aptDisabled). A field value may continue on the following lines that start with a space or a tab.
 * - Fails (exit 1) if no Ubuntu archive URI remains, because the install would then find no package.
 * - Prints one JSON line with the files kept and removed and their URIs, so the job log shows what changed.
 * - Without <root>/etc/apt (macOS, Windows) it changes nothing and exits 0.
 * root defaults to /. Tests pass a temporary directory.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// The Ubuntu archive as the runner image lists it: the mirror list file (deb822 "URIs: mirror+file:...") or an
// archive, security or ports host of ubuntu.com (for example http://azure.archive.ubuntu.com/ubuntu/).
export const UBUNTU_URI = /^(?:mirror\+file:\/etc\/apt\/apt-mirrors\.txt|https?:\/\/(?:[a-z0-9-]+\.)*(?:archive|security|ports)\.ubuntu\.com\/ubuntu(?:-ports)?\/?)$/

/** Whether a URI is the Ubuntu archive. The scheme and the host are compared without case (RFC 3986), the path with case. */
export function isUbuntuUri(uri) {
  return UBUNTU_URI.test(uri.replace(/^([a-z][a-z0-9+.-]*:(?:\/\/[^/]*)?)/i, (prefix) => prefix.toLowerCase()))
}

/**
 * The fields of each deb822 stanza (stanzas are separated by blank lines; a line that starts with a space or a tab
 * continues the previous field; lines that start with # are comments).
 */
export function deb822Stanzas(text) {
  const stanzas = []
  let fields = null
  let last = null
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (line.startsWith("#")) continue
    if (!line.trim()) { fields = null; last = null; continue }
    if (/^[ \t]/.test(line) && last) { fields[last] += ` ${line.trim()}`; continue }
    const match = /^([^:\s]+):\s*(.*)$/.exec(line)
    if (!match) continue
    if (!fields) { fields = {}; stanzas.push(fields) }
    last = match[1].toLowerCase()
    fields[last] = match[2].trim()
  }
  return stanzas
}

/**
 * Whether apt disables a deb822 stanza with this Enabled value. apt (apt-pkg/sourcelist.cc) skips a stanza when the value
 * is not empty and StringToBool (apt-pkg/contrib/strutl.cc) gives false: a whole-string integer 0 of strtol with base 0
 * (0, 00, 0x0, +0, -0), or no, false, without, off or disable without case. Other values, 1 and yes among them, are read.
 * apt's tag parser (apt-pkg/tagfile.cc) drops the white space around a value, also when the value starts on a following
 * line that begins with a space (`Enabled:` then ` no`), so the value is trimmed. Unlike apt, this also treats a value
 * that starts on a following line that begins with a tab as disabled (apt keeps the line end in that value and reads the
 * stanza).
 */
export function aptDisabled(value) {
  return /^(?:[+-]?(?:0+|0x0+)|no|false|without|off|disable)$/i.test((value ?? "").trim())
}

/** The URIs of a one-line-style (.list) or deb822-style (.sources) apt source file that apt reads. */
export function sourceUris(text, format) {
  const uris = []
  if (format === "sources") {
    for (const stanza of deb822Stanzas(text)) {
      if (aptDisabled(stanza.enabled)) continue
      uris.push(...(stanza.uris ?? "").split(/\s+/).filter(Boolean))
    }
  } else {
    for (const raw of text.split("\n")) {
      const line = raw.replace(/#.*$/, "").trim()
      if (!/^deb(?:-src)?\s/.test(line)) continue
      // deb [option=value ...] uri suite [component ...]
      const fields = line.replace(/^deb(?:-src)?\s+/, "").replace(/^\[[^\]]*\]\s*/, "").split(/\s+/)
      if (fields[0]) uris.push(fields[0])
    }
  }
  return uris
}

const formatOf = (name) => name.endsWith(".sources") ? "sources" : name.endsWith(".list") ? "list" : null

/** Decide which source files to keep. files: [{ path, name, text }] of sources.list.d. main: text of sources.list. */
export function planSources({ files, main = "" }) {
  const keep = []
  const remove = []
  for (const file of files) {
    const uris = sourceUris(file.text, formatOf(file.name))
    const entry = { path: file.path, uris }
    if (uris.every(isUbuntuUri)) keep.push(entry)
    else remove.push(entry)
  }
  const mainUris = sourceUris(main, "list")
  const ubuntu = [...mainUris, ...keep.flatMap((entry) => entry.uris)].filter(isUbuntuUri)
  return { keep, remove, main: mainUris, ubuntuUris: ubuntu.length }
}

/**
 * Move one source file aside. Below the system root (/) a process that is not root uses sudo, as on the GitHub runner;
 * below another root (the tests' temporary directory) the file is renamed directly. systemRoot lets a test take the sudo
 * branch below a temporary directory, with a run that records the commands.
 */
export function moveAside(from, to, { root, unused, uid = process.getuid?.(), run = execFileSync, systemRoot = "/" }) {
  if (resolve(root) === resolve(systemRoot) && uid !== 0) {
    run("sudo", ["mkdir", "-p", unused], { stdio: "inherit" })
    run("sudo", ["mv", "--", from, to], { stdio: "inherit" })
  } else {
    mkdirSync(unused, { recursive: true })
    renameSync(from, to)
  }
}

/** Move the source files that are not the Ubuntu archive aside (moveAside; uid, run and systemRoot are passed to it). */
export function prune(root = "/", { move, uid, run, systemRoot } = {}) {
  const apt = join(root, "etc/apt")
  if (!existsSync(apt)) return { changed: false, reason: `${apt} does not exist`, keep: [], remove: [] }
  const dir = join(apt, "sources.list.d")
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => formatOf(name)).sort()
    .map((name) => ({ path: join(dir, name), name, text: readFileSync(join(dir, name), "utf8") })) : []
  const main = existsSync(join(apt, "sources.list")) ? readFileSync(join(apt, "sources.list"), "utf8") : ""
  const plan = planSources({ files, main })
  if (plan.ubuntuUris === 0) throw new Error(`no Ubuntu archive source would remain in ${apt}: ${JSON.stringify(plan)}`)
  const unused = join(apt, "sources.list.d.unused")
  const doMove = move ?? ((from, to) => moveAside(from, to, { root, unused, uid, run, systemRoot }))
  for (const entry of plan.remove) {
    const to = join(unused, entry.path.slice(dir.length + 1))
    doMove(entry.path, to)
    entry.movedTo = to
  }
  return { changed: plan.remove.length > 0, ...plan }
}

export function main(argv = process.argv.slice(2)) {
  const [command, root = "/", ...rest] = argv
  if (command !== "prune" || rest.length) {
    console.error("usage: node scripts/verify/apt-sources.mjs prune [root]")
    return 2
  }
  try {
    console.log(`apt sources: ${JSON.stringify(prune(root))}`)
    return 0
  } catch (error) {
    console.error(`apt sources: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main())
