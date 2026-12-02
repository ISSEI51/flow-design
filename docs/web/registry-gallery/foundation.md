# Registry & Gallery v0.1 — Common Foundation contract

Status: Phase 1 review candidate. The site and Registry distribution are **not published**. Pages v0.1 was approved in PR #15 (`8c273fd`). This contract defines the extension points for Phase 2; it does not claim those features are complete.

## Scope and ownership

| Area | Source of truth | Phase 2 owner / extension |
| --- | --- | --- |
| Routes, locale copy, sitemap eligibility | `site/content/pages.json` | Website, Documentation, Gallery add pages through this manifest; shared edits require integration review |
| Site layout and navigation | `site/src/app.tsx`, `site/src/style.css` | Website proposes shared changes in a separate review |
| Locale and theme preference | `site/src/preferences.ts` | Theme Builder owns only its isolated builder state; no global token mutation |
| Registry source and public item inventory | `registry/` and the future Registry manifest | Registry owner adds shadcn item metadata, dependency graph, and generated JSON; site imports/reads those records, never copies component source |
| Preview implementation | `registry/` plus existing `preview/src/reference/pages/` | Preview owner supplies adapter modules per item; each complex preview uses an iframe |
| Search | existing Markdown in `docs/web/`, generated `site/dist/search-index.json` | Documentation owner adds translated documents and route mapping, not a second hand-maintained index |
| Site build and validation | `site/vite.config.ts`, `site/scripts/` | Quality owner integrates these commands into CI and publishing, preserving `scripts/verify/full-pair.sh` |

No site package is imported from `registry/`. The existing `@/` alias in site and preview points to `registry/`; the Registry does not depend on either consumer. The site adds no npm dependency.

## Routes and content

Information architecture: [editable draw.io](information-architecture.drawio), [light SVG](information-architecture-light.svg), [dark SVG](information-architecture-dark.svg). Regenerate both SVGs from the native diagram with `node scripts/diagrams/render-registry-gallery.mjs` (draw.io CLI; override `DRAWIO_CLI` when needed).

`site/content/pages.json` is the page manifest. Every entry has a stable `id`, language-independent `path`, `source` document, `published` flag, and `ja`/`en` copy with the same fields. `site/src/content.ts` exposes `PageId`, `Locale`, `pageUrl()`, and `routeFromPath()`. The pathname is under `/flow-design/`, including direct `/ja/` and `/en/` URLs. Add a new page by adding one manifest entry, both locale objects, a real source document, and a site view when the page needs more than the common overview. Preserve the same `id` across languages so the selector stays on the same page. Route slugs are stable and language neutral. The fallback for a missing localized item is its section landing page; do not emit a broken link.

The current Philosophy, Docs, and Gallery pages are navigable Phase 1 overviews that link to the established repository source. Their `published: false` prevents them from entering the public sitemap and adds `noindex`. Change this flag only when the corresponding Phase 2 content is ready. Home is indexed. This avoids listing preliminary explanations as completed documentation while keeping the route contract executable.

`npm run site:build` runs Vite with `base: "/flow-design/"`, then creates `site/dist/{ja,en}/.../index.html` for GitHub Pages. Each generated page includes static visible text, language, title, description, canonical, reciprocal `hreflang` including `x-default`, OGP, and an early theme script. `/flow-design/` is an automatic language selector with English and Japanese non-JavaScript links and `noindex`; it is not in the sitemap. This is a Vite multi-output static build, with no server rewrite requirement. Publish `site/dist` at the project site root when authorized.

## Locale and theme API

Language resolution: explicit URL > saved manual selection > first supported `navigator.languages` entry > English. `preferredLocale()`, `browserLocale()`, `saveLocale()` handle localStorage denial without throwing. Explicit URLs always win and do not overwrite the saved choice. The language selector saves only a manual selection and opens `pageUrl(nextLocale, currentPageId)`. Static HTML has the matching `lang`, so content is available before JavaScript.

`ThemePreference = "system" | "light" | "dark"`. Initial state follows `prefers-color-scheme`; manual state is saved when storage is available. `applyTheme()` only adds or removes `.dark` on `<html>` and sets `color-scheme`. The early inline script applies the same rule before the stylesheet renders. The Registry foundation defines light values only; `site/src/style.css` supplies the official site's dark semantic values without changing Registry tokens. Theme Builder must scope generated variables to its own preview/export; it must not alter the official site root tokens.

## Registry item metadata and examples

`registry/metadata/contract.ts` defines `RegistryItemMetadata`, a discriminated `RegistryFile` union, `ShadcnItemType`, and a draft Button extension example. `files` is the single source of product file paths and install targets; do not maintain a parallel `source` list. Each file has a `path` under `registry/` and a shadcn file `type`. `registry:page` and `registry:file` require `target` at the type level; other types may supply it. Supported target prefixes in this contract are `@components/`, `@ui/`, `@lib/`, `@hooks/`, `~/`, `app/`, and `src/`. The first four are the official alias placeholders. The Registry owner should complete one typed manifest for each installable item and generate `registry.json`, per-item JSON, installation commands, and site install UI from it. `@flow-design/button` is an **address shape**, not a verified install command in this phase. The example refers to `registry/components/ui/button.tsx` with `@ui/button.tsx`, `docs/web/components/button.md`, and an adapter key whose implementation should import `@/components/ui/button`; it must not copy the Button implementation. Dependency closure, target collisions, and installation remain unverified and the record is `draft`. Validate the generated data against the [official registry item schema](https://ui.shadcn.com/docs/registry/registry-item-json) before publishing; type checks alone do not validate JSON or target safety. Product installs must not acquire site routing, search, or translation packages.

## Preview boundary

`site/src/preview-contract.ts` defines versioned `PreviewSignal` (`ready`), `PreviewRequest` (`configure` or `reset`), and `PreviewResponse` (`applied` or `error`). Requests carry a bounded item ID, random connection generation, random request ID, locale, theme, optional state, and integer width 320–2560. `connectPreview()` accepts only an iframe with exactly `sandbox="allow-scripts"`, sets its URL to the fixed `/flow-design/preview-frame/` path on the current trusted origin, and adds only the item ID and generation to the fragment. The production origin is exactly `https://issei51.github.io`; local development permits only `127.0.0.1` ports 5198, 5199, and 5200. `site:dev` binds explicitly to `127.0.0.1` and prints `http://127.0.0.1:5198/flow-design/` at its default port. The development middleware serves `/flow-design/preview-frame/` as `text/html` and `/flow-design/preview-contract.js` as `text/javascript`; the static build writes those same bytes into `site/dist`. Both paths are produced by `site/scripts/preview-artifacts.mjs`, so neither path falls through to Vite's app HTML during development. The child is an inline-script document, avoiding cross-origin module loading from an opaque-origin document on GitHub Pages. It has no Registry or site account data.

Without `allow-same-origin`, the child has an opaque origin and parent-side `event.origin` is `"null"`. The parent checks this value, the exact iframe URL and sandbox, `event.source === frame.contentWindow`, the bounded message shape, item ID, current generation, and current request ID. A stale response is ignored. The child derives the expected parent origin from its validated fixed physical URL and accepts only `event.origin` equal to that exact origin and `event.source === window.parent`; it validates the same request schema and its own item ID/generation. Child responses use that exact origin as `targetOrigin`. Parent requests must use `"*"` because an opaque child origin cannot be expressed as a concrete `targetOrigin`; this channel therefore carries **no secrets**, user content, credentials, or untrusted URLs. Preview code must be repository controlled and must not navigate itself or request additional sandbox permissions. Do not add `allow-same-origin` to a same-host script-capable iframe. If untrusted previews become a requirement, revisit the hosting boundary before accepting them.

Reload rotates the generation, forces a new document load through `about:blank`, and clears the current request. Removing the frame automatically disconnects the listener; consumers should also call `disconnect()` on unmount. The embedded document is a connection fixture, not a completed Component/Pattern/Page preview. Phase 2 adapters should provide a title, lazy loading, visible load/error state, and unmount offscreen frames. Direct rendering remains for low-interference components. The [MDN sandbox guidance](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/General_embedding_technologies) explains why `allow-scripts` and `allow-same-origin` must not be combined for same-origin content; [MDN postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage) documents the opaque-origin target restriction.

## Search and lazy loading

`site/scripts/postbuild.mjs` reads **all** headings from `docs/web/**/*.md` and creates a static search index. It compares the indexed heading count with the source count during build; `site:verify` independently compares each indexed heading with its source Markdown. On the review corpus, 124 entries contain 1,732 Markdown headings; the index is 65,233 bytes raw and 14,176 bytes gzip. Removing the former 18-heading cap added 7,417 raw bytes and 1,685 gzip bytes. Existing Japanese source documents link to their GitHub source until site routes and translations exist. Phase 2 should map document IDs to localized site paths in one manifest and generate translated title, summary, aliases, headings, and related terms from localized documents. The current `SearchDialog` loads only after the search control or Cmd/Ctrl+K opens, fetches the index then, and uses the existing Registry Command for filtering, arrow keys, Enter, Escape, and focus management. The shortcut and platform label now use the extracted Registry Command shortcut functions in `registry/components/ui/command-shortcut.ts`; `command.tsx` re-exports the same API for compatibility. Results in the current locale sort first; language labels identify other results. IME composition does not trigger the shortcut. Future page and preview adapters should use dynamic imports so the 39/27/20 inventory is not part of the Home bundle.

## Build and review commands

```sh
npm ci
npm run site:typecheck
npm run site:build
npm run site:verify
npm run site:test
npm run site:test:dev
SITE_PORT=5198 npm run site:dev
npx vite preview --config site/vite.config.ts --host 127.0.0.1 --port 5199 --strictPort
```

`site:verify` checks every explicit localized HTML page, links, source paths, sitemap eligibility, and generated search entries. `site:test:dev` builds the site for byte comparison, starts the documented development command on `127.0.0.1:5198`, checks both preview URLs and their MIME types, and exercises a real managed iframe with initialization, requests, reload, and disconnection. `site:test` exercises the built static output on `127.0.0.1:5200`. `site:dev` is a client development server; static SEO and direct access must be checked against the built preview server. Its 5198/5199/5200 ports are separate from the existing preview 5173/5174 and full-pair 5488. `site/dist`, `site/test-results-dev`, and `site/screenshots` are ignored; capture PR evidence there or attach it to the PR. Existing preview validation remains `npm run typecheck`, `npm run preview:build`, `npm run test:tokens`, and the full-pair script where required. Do not run full-pair concurrently in separate worktrees; honor its shared lock, power/sleep checks, verdict file, and exit code. Quality & Release owns CI and Pages settings after approval.

## External decisions checked on 2026-12-02

- [Vite build and public base path](https://vite.dev/guide/build): the `base` option rewrites built assets for a project subpath; explicit HTML files provide direct access without Pages fallback routing.
- [Vite Node support](https://vite.dev/guide/) and [Node release page](https://nodejs.org/en/download/current/): Vite 8 supports Node 20.19+ or 22.12+; Node 26 is current LTS. The existing lockfile and Vite 8 are retained; CI runtime selection belongs to Quality & Release.
- [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site): a custom Actions workflow can upload a static artifact and deploy on the default branch. This phase does not configure or deploy Pages.
- [shadcn namespaced registries](https://ui.shadcn.com/docs/registry/namespace), [components.json](https://ui.shadcn.com/docs/components-json), and [registry item schema](https://ui.shadcn.com/docs/registry/registry-item-json): namespace URL templates are supported; `registryDependencies` must use fully qualified item addresses for this namespace, and files/targets follow the current schema. Distribution and installation testing belong to the Registry and Quality owners.

## Open boundaries

Phase 2 still owns complete translated content, Gallery details, interactive previews, Theme Builder, Registry JSON and install verification, CI, Pages settings, and the license decision. The current overviews and source search links must be replaced or intentionally retained during those additions. Direct page content is static and then mounted by React; document-specific rendering can replace the common overview while keeping the manifest and generated head contract.
