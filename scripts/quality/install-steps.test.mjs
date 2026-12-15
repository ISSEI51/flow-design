import assert from "node:assert/strict"
import { test } from "node:test"
import { checkThemeImport, existingProjectCss, markdownStepTexts, nextThemeImport, parseSteps, relativeImport, stepBlocks, stepsFromPages, stepTexts } from "./install-steps.mjs"

const css = '@import "tailwindcss";\n@import "tw-animate-css";\n@import "shadcn/tailwind.css";\n@import "./flow-design/foundation/theme.css";'
const blocks = [
  "npx shadcn@4.23.1 init -t vite -b base -p nova -n my-app --no-monorepo\ncd my-app",
  'npx shadcn@4.23.1 registry add "@flow-design=https://issei51.github.io/flow-design/r/{name}.json"',
  "npx shadcn@4.23.1 add @flow-design/button",
  css,
]
const escape = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
// Step 4's text gives the theme.css path for Next.js app/globals.css, as the built page renders it (code spans, React text
// separators).
const nextText = (path) => `Load the Foundation <!-- -->(from Next.js <code>app/globals.css</code>: <code>${escape(path)}</code>).`
const texts = (next = "../flow-design/foundation/theme.css") => ["Step 1 with <code>components.json</code>", "Step 2", "Step 3", nextText(next)]
const page = (codes, stepText = texts()) => `<main><h2>Install</h2><ol class="docs-steps">${codes.map((code, i) => `<li><p>${stepText[i] ?? `Step ${i + 1}`}</p><pre><code>${escape(code)}</code></pre></li>`).join("")}</ol><pre><code>not a step</code></pre></main>`

test("the steps are the code blocks of the one numbered list, unescaped", () => {
  assert.deepEqual(stepBlocks(page(blocks)), blocks)
  assert.throws(() => stepBlocks("<main></main>"), /one list of install steps; found 0/)
  assert.throws(() => stepBlocks(page(blocks) + page(blocks)), /found 2/)
})

test("the four documented steps are read into the commands the job runs", () => {
  const steps = parseSteps(blocks, "4.23.1")
  assert.deepEqual([steps.project, steps.namespace, steps.registryUrl, steps.item], ["my-app", "@flow-design", "https://issei51.github.io/flow-design/r/{name}.json", "button"])
  assert.equal(steps.css, `${css}\n`)
  assert.equal(steps.themeImport, "./flow-design/foundation/theme.css")
  const fromPages = stepsFromPages({ ja: page(blocks), en: page(blocks) }, "4.23.1")
  assert.deepEqual(fromPages.blocks, blocks)
  assert.equal(fromPages.nextImport, "../flow-design/foundation/theme.css")
})

test("the step texts are read with code spans in backticks, from the page and from the source document", () => {
  assert.deepEqual(stepTexts(page(blocks)), ["Step 1 with `components.json`", "Step 2", "Step 3",
    "Load the Foundation (from Next.js `app/globals.css`: `../flow-design/foundation/theme.css`)."])
  const markdown = "# Get Started\n\n## 導入\n\n1. 作る。\n\n   ```sh\n   npx shadcn\n   ```\n\n2. 登録する。\n\n## 製品への接続\n\n1. not a step\n"
  assert.deepEqual(markdownStepTexts(markdown), ["作る。", "登録する。"])
  assert.deepEqual(markdownStepTexts("# no install section\n"), [])
})

test("step 4 gives one theme.css path for Next.js app/globals.css", () => {
  assert.equal(nextThemeImport("（Next.js の `app/globals.css` からは `../flow-design/foundation/theme.css`）"), "../flow-design/foundation/theme.css")
  assert.throws(() => nextThemeImport("import `theme.css` with a relative path"), /found \[\]/)
  assert.throws(() => nextThemeImport("`app/globals.css`: `../flow-design/foundation/tokens.css`"), /one theme\.css path/)
  assert.throws(() => nextThemeImport("`app/globals.css`: `../a/flow-design/foundation/theme.css`; `app/globals.css`: `./flow-design/foundation/theme.css`"), /found \[/)
  // A page without the Next.js path, or with different paths in the two languages, stops the job.
  assert.throws(() => stepsFromPages({ ja: page(blocks, ["a", "b", "c", "d"]), en: page(blocks) }, "4.23.1"), /one theme\.css path/)
  assert.throws(() => stepsFromPages({ ja: page(blocks, texts("./flow-design/foundation/theme.css")), en: page(blocks) }, "4.23.1"),
    /different Next\.js theme\.css paths: \.\/flow-design\/foundation\/theme\.css, \.\.\/flow-design\/foundation\/theme\.css/)
})

test("the documented import must be the path from the global CSS file to the installed theme.css", () => {
  assert.equal(relativeImport("src/index.css", "src/flow-design/foundation/theme.css"), "./flow-design/foundation/theme.css")
  assert.equal(relativeImport("app/globals.css", "flow-design/foundation/theme.css"), "../flow-design/foundation/theme.css")
  assert.equal(relativeImport("globals.css", "flow-design/foundation/theme.css"), "./flow-design/foundation/theme.css")
  assert.equal(checkThemeImport("next", "../flow-design/foundation/theme.css", "app/globals.css", "flow-design/foundation/theme.css"), "../flow-design/foundation/theme.css")
  // The review's mutant (independent review of PR #91, M3): the Next.js path written as in a Vite project. The job installs
  // theme.css at flow-design/foundation/theme.css in the Next.js project (no src/), so the import from app/globals.css is ../.
  assert.throws(() => checkThemeImport("next", "./flow-design/foundation/theme.css", "app/globals.css", "flow-design/foundation/theme.css"),
    /next: Get Started imports "\.\/flow-design\/foundation\/theme\.css" in app\/globals\.css, but theme\.css is installed at flow-design\/foundation\/theme\.css, so the import is "\.\.\/flow-design\/foundation\/theme\.css"/)
  assert.throws(() => checkThemeImport("vite", "../flow-design/foundation/theme.css", "src/index.css", "src/flow-design/foundation/theme.css"), /so the import is "\.\/flow-design/)
})

test("a step in another form stops the job before it runs any step", () => {
  const changed = (index, value) => blocks.map((block, i) => i === index ? value : block)
  for (const [name, value, problem] of [
    ["three steps", blocks.slice(0, 3), /4 install steps; found 3/],
    ["five steps", [...blocks, "npm run dev"], /found 5/],
    ["another CLI version", changed(0, blocks[0].replaceAll("4.23.1", "4.24.0")), /step 1/],
    ["no cd", changed(0, blocks[0].split("\n")[0]), /step 1/],
    ["cd to another directory", changed(0, blocks[0].replace("cd my-app", "cd app")), /step 1/],
    ["an extra command in step 1", changed(0, `${blocks[0]}\nnpm install`), /step 1/],
    ["a Registry without {name}", changed(1, blocks[1].replace("{name}.json", "registry.json")), /step 2/],
    ["a Registry over HTTP", changed(1, blocks[1].replace("https://", "http://")), /step 2/],
    ["an item of another namespace", changed(2, "npx shadcn@4.23.1 add @other/button"), /step 3/],
    ["two items", changed(2, "npx shadcn@4.23.1 add @flow-design/button @flow-design/input"), /step 3/],
    ["a command in step 4", changed(3, `${css}\nnpm run dev`), /step 4/],
    ["no Tailwind import in step 4", changed(3, '@import "./flow-design/foundation/theme.css";'), /step 4/],
    // Independent review of PR #91, M10: without shadcn/tailwind.css the build still passes, with Tailwind's own variants.
    ["no shadcn/tailwind.css import in step 4", changed(3, css.replace('@import "shadcn/tailwind.css";\n', "")), /step 4 must import "shadcn\/tailwind\.css"/],
    ["shadcn/tailwind.css only in a comment", changed(3, css.replace('@import "shadcn/tailwind.css";', '/* @import "shadcn/tailwind.css"; */')), /shadcn\/tailwind\.css/],
    ["no theme.css import in step 4", changed(3, css.replace('\n@import "./flow-design/foundation/theme.css";', "")), /theme\.css once; found \[\]/],
    ["two theme.css imports in step 4", changed(3, `${css}\n@import "../flow-design/foundation/theme.css";`), /theme\.css once/],
  ]) assert.throws(() => parseSteps(value, "4.23.1"), problem, name)
  // The Japanese and English pages must list the same steps.
  assert.throws(() => stepsFromPages({ ja: page(blocks), en: page(changed(2, "npx shadcn@4.23.1 add @flow-design/input")) }, "4.23.1"), /different install steps/)
})

// The global CSS that shadcn 4.23.1 `init -t vite -b base -p nova` wrote (2026-12-15), shortened inside the blocks.
const generated = `@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "@fontsource-variable/geist";

@custom-variant dark (&:is(.dark *));

@theme inline {
  --font-sans: 'Geist Variable', sans-serif;
  --color-primary: var(--primary);
}

:root {
  --background: oklch(1 0 0);
  --primary: oklch(0.205 0 0);
}

.dark {
  --background: oklch(0.145 0 0);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`

test("step 4 for an existing project removes the generated theme blocks and imports theme.css after the last import", () => {
  const { css: result, removed } = existingProjectCss(generated, "../flow-design/foundation/theme.css")
  assert.deepEqual(removed, ["@theme inline", ":root", ".dark"])
  assert.equal(result, `@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "@fontsource-variable/geist";
@import "../flow-design/foundation/theme.css";

@custom-variant dark (&:is(.dark *));
@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`)
  // A block nested in another (here `.dark` inside @layer) is not a generated top-level block and stays.
  const nested = existingProjectCss(`${generated}@layer components {\n  .dark { color: red; }\n}\n`, "./x.css")
  assert.match(nested.css, /@layer components \{\n {2}\.dark \{ color: red; \}\n\}/)
  // A file without one of the three blocks is not the generated file: the job stops.
  assert.throws(() => existingProjectCss(generated.replace(/\.dark \{[^}]*\}\n/, ""), "./x.css"), /no \.dark block/)
  assert.throws(() => existingProjectCss(generated.replace("@layer base {", "@layer base {{"), "./x.css"), /unclosed block/)
  assert.throws(() => existingProjectCss(":root { --a: 1; }\n.dark { --a: 2; }\n@theme inline { --b: 1; }\n", "./x.css"), /no @import/)
})
