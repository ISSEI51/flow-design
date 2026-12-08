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

In the initial fixed package `42a9340`, the Codex customer and dashboard runs read `registry.md` but did not request the fixed catalog, attempt the CLI install, or import an item. The browser tool refusal in those runs was separate from Registry access. The initial artifacts remain in the validation record. The revision `442f06d` makes asset selection and actual use a distinct implementation step and preserves a fallback for incompatible or inaccessible items. The same prompts, fixtures, and assessment criteria are used in the follow-up.

## Release boundary

Follow [installation.md](installation.md) for an announced Skill commit or tag and [compatibility.md](compatibility.md) for verified clients and scopes. Publish the Skill under its own release identifier after approval. Keep the existing Registry distribution and release independent.
