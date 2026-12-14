# Agent Skills v0.1 integration review

## Scope

The candidate adds one MIT-licensed Agent Skill, a Japanese and English Docs entry, and isolated validation fixtures. It uses the released Flow Design source at commit `48d9cdaaa0dd567de38aa4855a76e673c882f67d` and Registry `v0.1.0`. The Skill's proposed release identifier is `agent-skills-v0.1.0`. Skill installation copies guidance into a client discovery directory. Installing or updating the Skill does not run shadcn or edit product source.

The site guide has its own localized content shared by the client and the static generator. Existing Docs and Get Started provide the entry point. Website Improvement is developed separately in [PR #43](https://github.com/ISSEI51/flow-design/pull/43). A three-way merge simulation checks that the Skill route and the separate website changes can coexist.

## Review criteria and evidence

- **Design:** Trace the design sequence and examples to the fixed principles, aesthetic criteria, and patterns. Check that decisions allow brand adaptation and preserve business rules, accessibility, and safety.
- **Skill:** Check frontmatter, when the Skill should be selected, the five load-on-demand references, fixed documentation links, and the standalone package. Report discovery, actual content access, and task correctness separately.
- **Registry:** Look up the fixed catalog and confirm relevant item bytes against the release manifest. Inspect the shadcn plan before installation and check the rendered UI afterward. Compare the candidate's Registry tree and dependencies with the fixed baseline.
- **Validation:** Use independent sessions on fresh copies of the fixtures. Record actual instructions, references opened, artifact changes, browser observations, and limits. Apply the evidence requirements in [validation.md](validation.md).

On December 8, 2026, the 113 fixed Registry JSON files and one tarball served by GitHub Pages all returned HTTP 200 and matched their manifest SHA-256 values. The Registry tag still resolved to the fixed source commit. The public Button item installed in isolated projects using the published CLI baseline, shadcn 4.23.1. A separate run with 4.24.1 confirmed a fixed-URL Button install with that version. These results cover Button installation and artifact integrity.

The package checker validates local links and source pinning. Isolated negative checks for a raw source using `main`, a Registry URL using `latest`, a missing authoritative manifest link, and a link outside the package all returned exit code 1. The site test checks the fixed catalog link in both locales.

## Independent review

The independent implementation reviewer reproduced two High findings in the initial candidate. The package checker accepted mutable source URLs and an invalid manifest link, and both site locales linked to a Registry directory that returned HTTP 404. The reviewer confirmed the fixes against `21482628556cf3aef46cef6742f9d27198c5fbb2`; no new Critical or High findings were identified in the implementation. The reviewer also confirmed that the guarded installation commands leave an existing Skill intact.

The standalone package checker does a local hash spot check for the catalog and Button. Candidate and public Registry integrity are checked separately against the full manifest. The reviewer compared all 114 files in the candidate archive and all 114 entries in the public HTTP record.

The integrated site passed the local 54-test Chromium suite. A separate merge simulation with Website Improvement at `66ba2414a6983df1c3555657535847f11218f877` built both site changes, verified 234 localized pages and 134 bilingual diagrams, and passed the 11 focused browser tests.

## Registry behavior in client runs

In the initial fixed package `42a9340`, Claude Code B, C, and D and Codex B, C, and D did not install or import a fixed Registry item; Codex C did not open `registry.md`. The browser tool refusal in the Codex runs was separate from Registry access. The revision `442f06d` makes asset selection and actual use a distinct implementation step and preserves a fallback for incompatible or inaccessible items. The same prompts, fixtures, and assessment criteria were used in the follow-up.

With `442f06d`, Claude Code B-r2b and C-r2b installed fixed items with the CLI and imported them in the rendered screen. Claude Code D-r2b selected `metric-overview` and `table`, but its project-local `node_modules/.bin/shadcn` command was denied by the session allowlist, and it built the screen by hand. The revision `bde6876` states the command with its version, `npx shadcn@4.23.1 add --dry-run @flow-design/<item>`. With `bde6876`, Claude Code D-r3 used that form on its first attempt and installed and imported both items. With `442f06d`, Codex revised B, C, and D fetched the catalog, added fixed items with shadcn `4.23.1` (B with the project-local binary, C and D with `npx shadcn@4.23.1`), and imported and rendered them. Codex has no run with `bde6876`. Each result is one run; the initial artifacts remain in the [validation record](validation.md#recorded-client-results-2026-12-08).

## Release boundary

Merging this change publishes the Skill. `published` in `site/content/pages.json` controls only `noindex` and the sitemap; it does not hide a route. Every Pages deployment of `main` after the merge therefore serves `/ja/docs/agent-skills/` and `/en/docs/agent-skills/` with their links from the Docs index and Get Started. The page is marked `published: true` so that the merge is the deliberate publication and the page is indexed; the other Docs pages keep their current setting.

Publication is a run of these steps, in order, once the owner's conditions hold (Critical and High findings resolved, the final Skill verified on both clients, required CI and the independent review complete, Japanese and English installation documents complete, the published Registry unchanged):

1. **Merge** this pull request into `main` with a merge commit. Nothing changes from `published: false` at the merge: `docs-agent-skills` is already `published: true` in this change, and no other page setting changes.
2. **Tag** the merge commit `agent-skills-v0.1.0` (annotated) and push the tag. Check that the remote tag resolves to the merge commit and that `<merge commit>:skills/flow-design` is tree `0a351bb2740ba351e2adeb86a27bab4641eab90b`, the tree of the validated Skill `c3d60a3`. Pushing a tag starts no workflow. The installation steps check out this tag, so it must exist before the page is deployed. A GitHub Release is not required; whether to add one is the owner's decision.
3. **Deploy Pages** with `pages-site-update.yml` (`workflow_dispatch` on `main`, `approved_sha` = the `main` head at dispatch time, which must contain the merge commit and have a successful push Quality run with `plan`, `static`, and `site-browser`). Its gate (`scripts/quality/site-update-gate.mjs`, changed by pull request #51, on `main` since `06de7c8`) accepts a site-only update after `v0.1.1` when `registry/` and `package-lock.json` are unchanged from the `v0.1.1` tag; this change modifies neither. `pages-manual.yml` deploys only a release tag commit and is not used.
4. **Check the public site.** `/ja/docs/agent-skills/` and `/en/docs/agent-skills/` return 200 without a `noindex` meta element and are listed in `sitemap.xml`; the Docs index and Get Started in both locales link to them. From a checkout of the deployed commit, `node scripts/registry/publish-artifacts.mjs <dir>` followed by `node scripts/quality/check-release-http.mjs published <dir>` exits 0: it fetches every file and package under `r/v0.1.0/` and `r/v0.1.1/` and compares each with the SHA-256 in `registry/releases/manifest.json` and with the bytes built from the repository (226 item files and 2 packages), and it also checks the latest URLs, the changelog, and HTTP 404 for missing items. The site-update workflow runs the same check before it deploys. On 2026-12-14, before the merge, it passed against the public site.

The Registry archives, the tags `v0.1.0` and `v0.1.1`, and their Releases do not change. Follow [installation.md](installation.md) for the Skill tag and [compatibility.md](compatibility.md) for verified clients and scopes.
