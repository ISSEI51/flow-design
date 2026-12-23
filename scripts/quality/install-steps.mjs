// The install steps that Get Started shows, read from the built static HTML (site/dist/<locale>/docs/get-started/index.html
// in candidate mode, the public page in published mode). The registry-install job runs these steps, so a change to the
// documented steps is checked by the job without a copy of the steps in the job's code.
import { posix } from "node:path"

const entities = { "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&gt;": ">", "&lt;": "<", "&amp;": "&" }
const unescapeHtml = (value) => value.replace(/&(?:quot|#39|#x27|gt|lt|amp);/g, (entity) => entities[entity])

function stepList(html) {
  const lists = [...html.matchAll(/<ol class="docs-steps">([\s\S]*?)<\/ol>/g)]
  if (lists.length !== 1) throw new Error(`Get Started must have one list of install steps; found ${lists.length}`)
  return lists[0][1]
}

/**
 * The code blocks of the numbered install steps (`<ol class="docs-steps">`), in order, as the reader copies them. The elements
 * inside a block (site/src/docs.tsx, CopyBlock) only control where a line wraps; they add no text.
 */
export function stepBlocks(html) {
  return [...stepList(html).matchAll(/<pre><code(?: [^>]*)?>([\s\S]*?)<\/code><\/pre>/g)].map((match) => unescapeHtml(match[1].replace(/<[^>]+>/g, "")))
}

/** The text of each numbered step (its paragraph), with each `<code>` span written as `code`, as in the source document. */
export function stepTexts(html) {
  return [...stepList(html).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((item) =>
    unescapeHtml((/<p>([\s\S]*?)<\/p>/.exec(item[1])?.[1] ?? "").replace(/<code>([\s\S]*?)<\/code>/g, "`$1`").replace(/<[^>]+>/g, "")))
}

/** The text of each numbered step in the 導入 section of docs/web/registry-gallery/get-started.md. */
export function markdownStepTexts(markdown) {
  const section = markdown.split("\n## 導入\n", 2)[1]?.split("\n## ", 1)[0] ?? ""
  return [...section.matchAll(/^\d+\. (.+)$/gm)].map((match) => match[1])
}

const THEME = /(?:^|\/)flow-design\/foundation\/theme\.css$/

/**
 * The theme.css import that step 4's text gives for the global CSS of an existing Next.js project (`app/globals.css`):
 * the code span after `app/globals.css` in the same parenthesis or sentence.
 */
export function nextThemeImport(text) {
  const found = [...text.matchAll(/`app\/globals\.css`[^`]*`([^`]+)`/g)].map((match) => match[1])
  if (found.length !== 1 || !THEME.test(found[0]))
    throw new Error(`step 4 must give one theme.css path for Next.js \`app/globals.css\`; found ${JSON.stringify(found)}`)
  return found[0]
}

/** The import path of `to` from the CSS file `from` (both relative to the project root), as CSS `@import` writes it. */
export function relativeImport(from, to) {
  const path = posix.relative(posix.dirname(from), to)
  return path.startsWith("../") ? path : `./${path}`
}

/**
 * The documented theme.css import must be the path from the global CSS file to the theme.css that the CLI installed in
 * the project; otherwise a reader who follows the documentation gets an import that does not resolve.
 */
export function checkThemeImport(label, documented, globalCss, theme) {
  const expected = relativeImport(globalCss, theme)
  if (documented !== expected)
    throw new Error(`${label}: Get Started imports "${documented}" in ${globalCss}, but theme.css is installed at ${theme}, so the import is "${expected}"`)
  return documented
}

/**
 * The four documented steps, checked for the form the job runs: 1 creates the project and enters it, 2 registers the
 * Registry, 3 adds an item, 4 is the global CSS. Any other form fails, so that a changed step is not run half-way.
 */
export function parseSteps(blocks, cli) {
  if (blocks.length !== 4) throw new Error(`Get Started must have 4 install steps; found ${blocks.length}`)
  const [create, register, add, css] = blocks
  const npx = `npx shadcn@${cli} `
  const createLines = create.split("\n")
  const name = /^npx shadcn@\S+ init (?:.* )?-n ([A-Za-z0-9._-]+)(?: .*)?$/.exec(createLines[0] ?? "")?.[1]
  if (createLines.length !== 2 || !createLines[0].startsWith(`${npx}init `) || !name || createLines[1] !== `cd ${name}`)
    throw new Error(`step 1 must be "${npx}init … -n <name> …" and "cd <name>"; found ${JSON.stringify(create)}`)
  const registry = /^npx shadcn@\S+ registry add "(@[a-z0-9-]+)=(https:\/\/[^"\s]+\{name\}\.json)"$/.exec(register)
  if (!register.startsWith(`${npx}registry add `) || !registry)
    throw new Error(`step 2 must be "${npx}registry add \\"@<namespace>=https://…/{name}.json\\""; found ${JSON.stringify(register)}`)
  const item = /^npx shadcn@\S+ add (@[a-z0-9-]+)\/([a-z0-9-]+)$/.exec(add)
  if (!add.startsWith(`${npx}add `) || !item || item[1] !== registry[1])
    throw new Error(`step 3 must be "${npx}add ${registry[1]}/<item>"; found ${JSON.stringify(add)}`)
  if (!/^@import "tailwindcss";$/m.test(css) || /(?:^|\n)\s*(?:npx|npm|cd)\s/.test(css))
    throw new Error(`step 4 must be the global CSS; found ${JSON.stringify(css)}`)
  // shadcn/tailwind.css (shadcn 4.23.1) defines 9 custom variants, 7 keyframes and 24 utilities. Its data-checked: matches
  // [data-state="checked"] or [data-checked] not "false"; without the file, Tailwind's built-in data-checked: matches only
  // [data-checked], and the build does not fail.
  if (!/^@import "shadcn\/tailwind\.css";$/m.test(css)) throw new Error(`step 4 must import "shadcn/tailwind.css"; found ${JSON.stringify(css)}`)
  const themes = [...css.matchAll(/^@import "([^"]+)";$/gm)].map((match) => match[1]).filter((path) => THEME.test(path))
  if (themes.length !== 1) throw new Error(`step 4 must import the Foundation theme.css once; found ${JSON.stringify(themes)}`)
  return { blocks, project: name, namespace: registry[1], registryUrl: registry[2], item: item[2], css: `${css}\n`, themeImport: themes[0] }
}

/**
 * The steps of the Japanese and English pages, which must be the same, with the theme.css import that step 4's text gives
 * for Next.js (`nextImport`), which must also be the same in both languages.
 */
export function stepsFromPages(pages, cli) {
  const [ja, en] = [stepBlocks(pages.ja), stepBlocks(pages.en)]
  if (JSON.stringify(ja) !== JSON.stringify(en)) throw new Error("the Japanese and English Get Started pages list different install steps")
  const [jaNext, enNext] = [nextThemeImport(stepTexts(pages.ja)[3] ?? ""), nextThemeImport(stepTexts(pages.en)[3] ?? "")]
  if (jaNext !== enNext) throw new Error(`the Japanese and English Get Started pages give different Next.js theme.css paths: ${jaNext}, ${enNext}`)
  return { ...parseSteps(en, cli), nextImport: enNext }
}

/**
 * Step 4 for an existing project: remove the `:root`, `.dark` and `@theme inline` blocks that shadcn generated, and
 * import theme.css with a path relative to the global CSS file, after the file's last top-level `@import`.
 */
export function existingProjectCss(source, themeImport) {
  const removed = []
  let out = ""
  let i = 0
  while (i < source.length) {
    const open = source.indexOf("{", i)
    if (open < 0) { out += source.slice(i); break }
    // The prelude of the next top-level block starts after the previous `;` or `}` before the brace.
    const before = source.slice(i, open)
    const cut = Math.max(before.lastIndexOf(";"), before.lastIndexOf("}"))
    const preludeStart = i + cut + 1
    const prelude = source.slice(preludeStart, open).replace(/\/\*[\s\S]*?\*\//g, "").trim()
    let depth = 0
    let end = open
    for (; end < source.length; end++) {
      if (source[end] === "{") depth++
      else if (source[end] === "}" && --depth === 0) break
    }
    if (depth !== 0) throw new Error("the global CSS has an unclosed block")
    if ([":root", ".dark", "@theme inline"].includes(prelude)) {
      removed.push(prelude)
      out += source.slice(i, preludeStart).replace(/[ \t]*$/, "")
      i = end + 1
      while (source[i] === "\n" && source[i + 1] === "\n") i++
    } else {
      out += source.slice(i, end + 1)
      i = end + 1
    }
  }
  for (const required of [":root", ".dark", "@theme inline"])
    if (!removed.includes(required)) throw new Error(`the global CSS has no ${required} block to remove`)
  const imports = [...out.matchAll(/^@import [^;]+;$/gm)]
  if (!imports.length) throw new Error("the global CSS has no @import")
  const last = imports.at(-1)
  const at = last.index + last[0].length
  return { css: `${out.slice(0, at)}\n@import "${themeImport}";${out.slice(at)}`, removed }
}
