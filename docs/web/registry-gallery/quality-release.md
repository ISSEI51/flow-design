# Quality and release operations (Phase 2 candidate)

Status: implementation and review candidate. This document does not authorize GitHub Pages, a Release, or Registry distribution. The implementation base is `origin/main` at `89d65c7cc89bd3aa324cbb3b29607149ba061b21`, which contains PR #16.

## CI and local verification

`.node-version` fixes Node.js to 26.14.0 (Lithium LTS). This was the current official LTS on 2026-12-03 ([Node.js releases](https://nodejs.org/en/about/previous-releases), [26.14.0 announcement](https://nodejs.org/en/blog/release/v26.14.0/)). `npm ci` uses `package-lock.json`; `npm audit --audit-level=high`, `npm ls --all`, and `quality:licenses` check installed dependencies. Actions are pinned to full commit IDs and have read-only repository permission. Pull requests receive no Pages permission or secrets. Dependabot proposes npm and Actions updates; each proposal must pass normal review and CI.

The `Quality` workflow runs on pull requests and `main` pushes. Static checks cover source conflict markers, TypeScript, preview build, tokens, site build, translated route and search consistency, direct-access HTML, local links, 404, and artifact shape. `plan.mjs` chooses browser scope from changed paths. A site change runs the built-site Chromium suite. A preview change runs the existing component suite once. Registry, shared APIs, verification scripts, dependency configuration, or CI changes run the existing `full-pair.sh` two-run gate. The main branch also runs the full gate. This scope selection is conservative: an uncertain change belongs in the full gate.

The local command remains `caffeinate -i -s scripts/verify/full-pair.sh <empty-output-directory> <worktree-port>`. The script keeps its shared worktree lock, three workers, per-stage logs, same-HEAD and clean-tree checks, `verdict.json`, and 14 successful stages (seven stages twice). The Linux runner invokes the same script without an outer `caffeinate`; its built-in macOS checks are conditional on Darwin, so AC power and sleep prevention are recorded as `n/a` on Linux. The Linux job uses its own port 5489 and runner temporary directory. Linux Chromium/WebKit binaries, fonts, rendering, and focus timing can differ from local macOS, so the two results are reported separately. A failed stage is investigated by rerunning that stage or test alone, classifying product, test, or environment cause, and then executing a fresh two-run gate only after correction. Do not weaken expected results or add retries to obtain a pass.

The workflow currently consumes the Phase 1 site build. The Registry owner supplies `registry:build`, `registry:verify`, `site/dist/r/{name}.json`, `site/dist/r/v0.1.0/{name}.json`, and a generated catalog. After those paths and commands are integrated, the required Registry build, schema, dependency-closure, installation, and complete artifact checks are connected in a separate commit. A passing Phase 1 site job does **not** assert Registry distribution readiness. The Quality owner must verify the exact command and output contract with the Registry owner, then run the connected CI on a reviewable head.

## Static artifact and Pages boundary

`npm run quality:site` builds the Vite site at `/flow-design/`, creates a static `404.html`, validates the existing manifest and search checks, and verifies that each localized route has physical `index.html`. It also verifies that local asset links resolve within `site/dist`. `npm run quality:artifact` additionally requires Registry JSON and versioned item JSON. The artifact is local; this workflow has no `pages: write`, `id-token: write`, `upload-pages-artifact`, or `deploy-pages` step. The repository currently reports `has_pages: false` through the GitHub API. Do not change Pages settings or publish this artifact before the final human approval.

GitHub Pages serves paths below the project base when its publishing source is configured for GitHub Actions ([GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)). The published artifact must be the exact one that passed the release gate. Verify direct `/flow-design/ja/` and `/flow-design/en/` requests, nested routes, reload, 404, local assets, `search-index.json`, and Registry JSON. GitHub Pages chooses MIME type by extension rather than repository configuration ([GitHub Pages MIME types](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#mime-types-on-github-pages)); a local HTTP server and, after approval, the real Pages response must both return JSON with a JSON MIME type. A local server result alone cannot establish the hosted response.

## Version and rollback

The versioned `r/v0.1.0/` JSON is an immutable release input. Keep each released version's item files and internal dependencies together. The unversioned `r/{name}.json` path is a mutable latest pointer and must change only in the same validated artifact as the site's displayed version. A release candidate records the Git commit, Node version, lockfile, generated artifact digest, tests, and review decision. Build once, test that artifact twice, then deploy the same bytes only after approval. Do not rebuild with changed inputs between verification and publication.

To roll back after an approved publication, select the last approved artifact and its recorded digest, verify that its versioned Registry directory is complete, and redeploy that complete artifact. Then check the site version, unversioned item JSON, versioned URLs, and installation command against that artifact. Do not remove previously published versioned JSON, because pinned consumers may still request it. Keep publication and rollback under the coordinator's release control; neither action is automated here.

## Branch protection and release prerequisites

The main branch had no branch protection at the start of this work (GitHub API returned HTTP 404). After the workflow's check names have run successfully, configure an enforced `main` ruleset or protection rule requiring a pull request, independent approval, conversation resolution, and the stable Quality checks (`plan`, `static`, and the applicable browser/full gate); disallow force push and deletion. GitHub requires status checks to exist before they can be selected and notes that duplicate job names are ambiguous ([protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)). The coordinator manages the repository setting with the final integration schedule.

Release readiness additionally requires Registry schema and dependency checks for all 86 items, real shadcn CLI installations in fresh React/Vite and Next.js App Router projects, coexistence with an existing shadcn project, pinned-version and update checks, complete site translations and links, independent review, and the final two-run verification on the latest integration candidate. None of these can be inferred from a local Vite SSR pass. The Registry owner defines the generated data and command contract; Quality connects it in CI after integration.

## Manual prepublication checks

Record device, OS, browser, locale, theme, test steps, expected result, actual result, screenshot or trace path, and whether the issue blocks publication for every row. Emulation must be labelled as emulation.

| Priority | Environment and action | Expected result | Blocking if failed |
| --- | --- | --- | --- |
| P0 | iOS Safari and Android Chrome: open Home, nested Docs and Gallery URLs, reload, switch locale and theme, open preview and overlays | Correct route, no clipped content or horizontal scroll, controls respond, focus remains visible | Yes |
| P0 | Windows + NVDA and macOS + VoiceOver: keyboard through nav, search, dialogs, forms, and errors | Names, roles, order, announcements, and focus return match visible state | Yes |
| P0 | Japanese IME and password manager: search, forms, password and verification code | Composition does not submit early; autofill does not corrupt values or focus | Yes |
| P1 | iOS and Android: software keyboard, safe area, touch targets, Drawer gestures | Controls remain reachable and a gesture does not trigger twice | Yes for inaccessible primary actions |
| P1 | Windows, Linux, macOS: Japanese and English in Chromium, WebKit, Firefox where available | Fonts, charts, symbols, wrapping, light/dark colors remain legible | Yes for broken primary content |
| P1 | Excel or equivalent: open exported CSV | Encoding, quoting, dates, and formulas match the export contract | Yes for incorrect data |
| P1 | Reduced motion, keyboard-only operation, and focus restoration after overlays | Motion preference respected; all actions reachable; focus returns to the trigger | Yes for inaccessible primary actions |

## Performance evidence

The provisional site build at the base has JS chunks of approximately 237 kB for the entry and 147 kB for search (uncompressed Vite report); the search dialog is lazy-loaded. Track LCP (target ≤2.5 s), CLS (≤0.1), and lab interaction timings on the built static site in named browsers and hardware. Lighthouse Accessibility and SEO target 100, with the exact version and report retained. INP ≤200 ms needs field data or a clearly labelled laboratory interaction proxy; local Playwright actions do not establish field INP. Review code splitting, image and font loading, iframe startup count, and language/theme layout changes after the other Phase 2 features land. Do not claim targets met before measurements are recorded.
